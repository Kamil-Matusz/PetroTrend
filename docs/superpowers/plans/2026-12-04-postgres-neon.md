# PostgreSQL (Neon) Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the backend's persistence from MongoDB (Azure DocumentDB in production) to PostgreSQL (Neon in production) without changing the HTTP API.

**Architecture:** Spring Data JDBC replaces Spring Data MongoDB; Flyway owns the schema (one table, `fuel_prices`). Declarative reads move to SQL `@Query` methods (latest-per-fuel becomes `DISTINCT ON`), `/search` keeps its custom fragment but builds a relational `Query`/`Criteria` against `JdbcAggregateOperations`. The entity id becomes a database-generated `UUID`; the API keeps sending it as a string, so the frontend is untouched.

**Tech Stack:** Java 25, Spring Boot 4.1.1, Spring Data JDBC, Flyway, PostgreSQL 17, Testcontainers, GraalVM native image, Neon.

**Spec:** none written - the decisions come from the 2026-12-04 conversation and are all recorded in Global Constraints below.

## Global Constraints

- Java 25 and Spring Boot 4.1.1 stay as they are; the native image stays the production artifact.
- Spring Data JDBC, not JPA/Hibernate (one table, lighter in native image).
- PostgreSQL **17** everywhere: `compose.yaml`, Testcontainers, `smoke-test.sh`, the Neon project.
- Flyway owns the schema; migrations live in `PetroTrend.Backend/src/main/resources/db/migration`. No schema creation from code.
- No API change: `FuelPriceResponse.id` stays a `String` (UUID text), every `reasonCode` stays, the frontend is not modified.
- `price` is `BigDecimal` mapped to `NUMERIC(6, 2)` (matches `@Digits(integer = 4, fraction = 2)` on `FuelPriceRequest`) - never `double`.
- Uniqueness stays a database constraint on `(fuel_symbol, currency, date)`; `FuelPriceService.save` keeps catching `DuplicateKeyException` - no `existsBy` pre-read.
- Production connection comes only from env: `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`. Neon **direct** endpoint (not `-pooler`; Flyway's locking does not belong behind PgBouncer), `?sslmode=require`.
- Hikari: `maximum-pool-size: 5`, `minimum-idle: 0`, `idle-timeout: 60000` - an idle replica must not keep the Neon compute awake.
- `compose.yaml` publishes `5432` without a host port; never put `spring.datasource.url` in `application.yaml` (spring-boot-docker-compose discovers it).
- Test conventions unchanged: `//given` / `//when` / `//then`, sentence-style names, `final` everywhere in main code.
- Work on branch `Features/Postgres`; every commit only after the user approves it.
- Gradle needs `JAVA_HOME` = `~/.jdks/openjdk-25.0.2` locally (java is not on PATH).

## Review Focus

- `GET/PUT/DELETE /api/fuelPrices/{id}` with a non-UUID id (e.g. an old Mongo ObjectId still open in a browser tab) must answer `404 FUEL_PRICE_NOT_FOUND`, not `500` (Task 2 service test, Task 3 smoke test).
- A second single `POST` for the same fuel, currency and day must still answer `409 FUEL_PRICE_ALREADY_EXISTS` - depends on Spring Data JDBC surfacing Postgres `23505` as `DuplicateKeyException` (Task 1 repository test).
- A batch overwrite must update in place: same `id`, same `createdAt` (Task 1 repository test).
- `/latest` must return the newest day per (fuel, currency), sorted by fuel then currency, for an enum `Set` bound into `IN (...)` (Task 1 repository test).
- Migrated production data must match the old database row for row: same count, same `/latest` answer before and after cutover (Task 4 steps 4 and 6).

---

### Task 1: Postgres persistence layer

Everything here changes together - the build cannot compile half on Mongo, half on JDBC.

**Files:**
- Modify: `PetroTrend.Backend/build.gradle` (dependencies)
- Modify: `PetroTrend.Backend/compose.yaml` (whole file)
- Modify: `PetroTrend.Backend/src/main/resources/application.yaml`
- Create: `PetroTrend.Backend/src/main/resources/db/migration/V1__create_fuel_prices.sql`
- Delete: `PetroTrend.Backend/src/main/java/com/petrotrend/PetroTrend/config/MongoConfig.java`
- Create: `PetroTrend.Backend/src/main/java/com/petrotrend/PetroTrend/config/JdbcConfig.java`
- Modify: `PetroTrend.Backend/src/main/java/com/petrotrend/PetroTrend/entities/FuelPrice.java`
- Modify: `PetroTrend.Backend/src/main/java/com/petrotrend/PetroTrend/repositories/FuelPriceRepository.java`
- Modify: `PetroTrend.Backend/src/main/java/com/petrotrend/PetroTrend/repositories/FuelPriceRepositoryCustom.java`
- Modify: `PetroTrend.Backend/src/main/java/com/petrotrend/PetroTrend/repositories/FuelPriceRepositoryImpl.java`
- Modify: `PetroTrend.Backend/src/main/java/com/petrotrend/PetroTrend/services/FuelPriceService.java` (id type only)
- Modify: `PetroTrend.Backend/src/test/java/com/petrotrend/PetroTrend/TestcontainersConfiguration.java`
- Delete: `PetroTrend.Backend/src/test/java/com/petrotrend/PetroTrend/repositories/FuelPriceRepositoryImplTest.java`
- Create: `PetroTrend.Backend/src/test/java/com/petrotrend/PetroTrend/repositories/FuelPriceRepositoryTest.java`
- Modify: `PetroTrend.Backend/src/test/java/com/petrotrend/PetroTrend/services/FuelPriceServiceTest.java` (ids become UUIDs)

**Interfaces:**
- Produces:
  - `FuelPrice` - `@Table("fuel_prices")`, `@Id UUID id`, other fields and types unchanged, `@CreatedDate Instant createdAt`.
  - `FuelPriceRepository extends ListCrudRepository<FuelPrice, UUID>, FuelPriceRepositoryCustom` with
    `Optional<FuelPrice> findByFuelSymbolAndCurrencyAndDate(FuelSymbol, Currency, LocalDate)`,
    `List<FuelPrice> findInDateRange(LocalDate from, LocalDate to)`,
    `void deleteInDateRange(LocalDate from, LocalDate to)`,
    `List<FuelPrice> findLatestPerFuel(Set<FuelSymbol> fuelSymbols)`.
  - `FuelPriceRepositoryCustom` keeps only `Page<FuelPrice> search(FuelPriceFilter, Pageable)`.
  - `FuelPriceService` public signatures unchanged (ids stay `String`); internally `UUID.fromString(id)` for now - Task 2 hardens it.

- [ ] **Step 1: Swap dependencies in `build.gradle`**

Remove `spring-boot-starter-data-mongodb`, `spring-boot-starter-data-mongodb-test`, `org.testcontainers:testcontainers-mongodb`. Add:
`implementation 'org.springframework.boot:spring-boot-starter-data-jdbc'`,
`implementation 'org.springframework.boot:spring-boot-starter-flyway'`,
`implementation 'org.flywaydb:flyway-database-postgresql'`,
`runtimeOnly 'org.postgresql:postgresql'`,
`testImplementation 'org.springframework.boot:spring-boot-starter-data-jdbc-test'`,
`testImplementation 'org.testcontainers:testcontainers-postgresql'`.

- [ ] **Step 2: Write the schema `V1__create_fuel_prices.sql`**

```sql
CREATE TABLE fuel_prices (
    id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    fuel_symbol VARCHAR(8)    NOT NULL CHECK (fuel_symbol IN ('ON', 'PB95', 'PB98', 'LPG')),
    currency    VARCHAR(3)    NOT NULL CHECK (currency IN ('PLN', 'USD', 'EUR')),
    price       NUMERIC(6, 2) NOT NULL CHECK (price > 0),
    date        DATE          NOT NULL,
    source      VARCHAR(64),
    created_at  TIMESTAMPTZ   NOT NULL
);

CREATE UNIQUE INDEX fuel_prices_fuel_symbol_currency_date_key ON fuel_prices (fuel_symbol, currency, date DESC);
CREATE INDEX fuel_prices_date_idx ON fuel_prices (date);
```

Adding a value to `FuelSymbol` or `Currency` from now on also needs a migration that widens the `CHECK` - that is intended.

- [ ] **Step 3: Local runtime config**

`compose.yaml`: one service `postgres`, image `postgres:17`, env `POSTGRES_DB=petrotrend`, `POSTGRES_USER=petrotrend`, `POSTGRES_PASSWORD=secret`, ports `'5432'`.
`application.yaml`: drop `spring.mongodb` and `spring.data.mongodb`; keep `spring.data.web.pageable.max-page-size: 100`; add `spring.datasource.hikari` with the three values from Global Constraints.
`TestcontainersConfiguration`: the `@ServiceConnection` bean becomes `PostgreSQLContainer` (`org.testcontainers.postgresql`) on `postgres:17`.

- [ ] **Step 4: Write the failing repository integration test `FuelPriceRepositoryTest`**

`@DataJdbcTest`, `@AutoConfigureTestDatabase(replace = NONE)`, `@Import({TestcontainersConfiguration.class, JdbcConfig.class})` (slice tests do not pick up `@Configuration` classes, and auditing lives there). A helper `reading(FuelSymbol, Currency, String price, LocalDate date)` builds an unsaved `FuelPrice`. Dates below: `AUG_1 = 2026-08-01`, `AUG_15`, `AUG_31`, `SEP_1`.

Seed for the search tests: `ON/PLN/AUG_1`, `ON/PLN/AUG_31`, `ON/PLN/SEP_1`, `ON/EUR/AUG_15`, `PB95/PLN/AUG_15`.

| Test | Call | Assert |
|---|---|---|
| `searchAppliesEveryFilterWithInclusiveDateBounds` | `search(new FuelPriceFilter(ON, PLN, AUG_1, AUG_31), PageRequest.of(0, 20, Sort.by(DESC, "date")))` | dates `[AUG_31, AUG_1]`, `totalElements == 2` |
| `emptyFilterReturnsEveryRow` | `search(new FuelPriceFilter(null, null, null, null), PageRequest.of(0, 20))` | `totalElements == 5` |
| `openEndedRangeUsesSingleBound` | filter `from = AUG_31` only | dates `containsExactlyInAnyOrder(AUG_31, SEP_1)` |
| `pageableAppliesOffsetLimitAndSort` | seed five `ON/PLN` readings on five different days with prices `6.10, 6.20, 6.30, 6.40, 6.50`; `PageRequest.of(1, 2, Sort.by(DESC, "price"))` | prices `[6.30, 6.20]` (compare with `isEqualByComparingTo`), `totalElements == 5` |
| `latestPerFuelReturnsNewestDayPerFuelAndCurrencySortedByFuelThenCurrency` | seed `ON/PLN/AUG_1`, `ON/PLN/SEP_1`, `ON/EUR/AUG_15`, `PB95/PLN/AUG_15`, `LPG/PLN/SEP_1`; `findLatestPerFuel(Set.of(ON, PB95))` | `(fuelSymbol, currency, date)` exactly `[(ON, EUR, AUG_15), (ON, PLN, SEP_1), (PB95, PLN, AUG_15)]` |
| `findInDateRangeIsInclusiveAndNewestFirst` | search seed; `findInDateRange(AUG_1, AUG_31)` | dates `[AUG_31, AUG_15, AUG_15, AUG_1]` |
| `deleteInDateRangeRemovesOnlyRowsInsideBounds` | search seed; `deleteInDateRange(AUG_15, AUG_31)` | remaining dates `containsExactlyInAnyOrder(AUG_1, SEP_1)` |
| `secondReadingForSameFuelCurrencyAndDayThrowsDuplicateKeyException` | save `ON/PLN/AUG_1` twice (two fresh entities) | second `save` throws `DuplicateKeyException` |
| `saveAssignsIdAndCreatedAtAndUpdateKeepsThem` | save new; reload; set price `7.00`; save | first save: `id` and `createdAt` not null; after update: same `id`, same `createdAt`, price `7.00`, `count() == 1` |

- [ ] **Step 5: Run it to verify it fails**

Run: `./gradlew test --tests 'FuelPriceRepositoryTest'`
Expected: compilation FAIL (entity and repository are still Mongo types).

- [ ] **Step 6: Implement the persistence layer**

- `JdbcConfig`: `@Configuration @EnableJdbcAuditing`, replaces `MongoConfig`.
- `FuelPrice`: drop every Mongo annotation (`@Document`, `@CompoundIndex`, `@Indexed`, `@Field`); add `@Table("fuel_prices")` (Spring Data relational); `@Id` from `org.springframework.data.annotation`; `id` becomes `UUID`. Column names come from the default snake_case naming strategy.
- `FuelPriceRepository` queries (named parameters; the Boot Gradle plugin already compiles with `-parameters`):
  - `findInDateRange`: `SELECT * FROM fuel_prices WHERE date BETWEEN :from AND :to ORDER BY date DESC`
  - `deleteInDateRange`: `@Modifying`, `DELETE FROM fuel_prices WHERE date BETWEEN :from AND :to`
  - `findLatestPerFuel`: `SELECT DISTINCT ON (fuel_symbol, currency) * FROM fuel_prices WHERE fuel_symbol IN (:fuelSymbols) ORDER BY fuel_symbol, currency, date DESC, created_at DESC`
- `FuelPriceRepositoryImpl.search`: inject `JdbcAggregateOperations`; build one relational `Criteria` per non-null filter field (`fuelSymbol`, `currency`, `date` with `greaterThanOrEquals` / `lessThanOrEquals`), `Query.query(criteria)`; content = `findAll(query.with(pageable), FuelPrice.class)` as a `List`; page via `PageableExecutionUtils.getPage(content, pageable, () -> count(query, FuelPrice.class))` so the count is skipped on a partial first page, as today. `findLatestPerFuel` leaves the fragment.
- `FuelPriceService`: `getOrThrow` calls `fuelPriceRepository.findById(UUID.fromString(id))`. Nothing else changes.
- `FuelPriceServiceTest`: replace `"existing-id"` with a fixed `UUID` constant; expected id assertions compare against it.

If `findLatestPerFuel` fails because the enum `Set` is not converted for `IN`, change the `@Query` method to take `Collection<String>` and add a `default` method `findLatestPerFuel(Set<FuelSymbol>)` that maps to `name()` - the service signature stays. If the duplicate test sees a wrapper exception instead of `DuplicateKeyException`, unwrap it in `FuelPriceService.save` (catch the wrapper, rethrow `FuelPriceAlreadyExistsException` when its cause is a `DuplicateKeyException`), and change the repository test to assert on the cause.

- [ ] **Step 7: Run the whole suite**

Run: `./gradlew build`
Expected: BUILD SUCCESSFUL; `FuelPriceRepositoryTest` 9 passed; `PetroTrendApplicationTests.contextLoads` passes (Flyway ran V1 against Testcontainers).

- [ ] **Step 8: Check local run**

Run: `./gradlew bootRun`, then `curl -s localhost:8080/actuator/health`
Expected: `{"status":"UP"...}`; log shows `Successfully applied 1 migration to schema "public"`.

- [ ] **Step 9: Commit (after the user approves)**

```bash
git add -A PetroTrend.Backend
git commit -m "Store fuel prices in PostgreSQL with Spring Data JDBC and Flyway"
```

---

### Task 2: Non-UUID id answers 404

**Files:**
- Modify: `PetroTrend.Backend/src/main/java/com/petrotrend/PetroTrend/services/FuelPriceService.java` (`getOrThrow`)
- Test: `PetroTrend.Backend/src/test/java/com/petrotrend/PetroTrend/services/FuelPriceServiceTest.java`

**Interfaces:**
- Consumes: `FuelPriceRepository.findById(UUID)` from Task 1.
- Produces: no new public API; `findById`, `update`, `delete` throw `FuelPriceNotFoundException(id)` for an id that is not a UUID.

- [ ] **Step 1: Write the failing test**

`idThatIsNotUuidIsNotFoundWithoutQueryingTheDatabase`: `//when` `findById("65f1c0ffee0000000000abcd")` (a Mongo ObjectId shape); `//then` throws `FuelPriceNotFoundException`, and `verify(fuelPriceRepository, never()).findById(any())`.

- [ ] **Step 2: Run it to verify it fails**

Run: `./gradlew test --tests 'FuelPriceServiceTest.idThatIsNotUuidIsNotFoundWithoutQueryingTheDatabase'`
Expected: FAIL - `IllegalArgumentException: Invalid UUID string`.

- [ ] **Step 3: Implement `private static Optional<UUID> parseId(final String id)` in `FuelPriceService`**

Returns empty on `IllegalArgumentException`; `getOrThrow` becomes `parseId(id).flatMap(fuelPriceRepository::findById).orElseThrow(...)`.

- [ ] **Step 4: Run the service tests**

Run: `./gradlew test --tests 'FuelPriceServiceTest'`
Expected: all PASS.

- [ ] **Step 5: Commit (after the user approves)**

```bash
git add PetroTrend.Backend/src
git commit -m "Answer 404 for fuel price ids that are not UUIDs"
```

---

### Task 3: Native image, smoke test and docs

**Files:**
- Modify: `PetroTrend.Backend/scripts/smoke-test.sh`
- Create if needed: `PetroTrend.Backend/src/main/java/com/petrotrend/PetroTrend/config/NativeHints.java`
- Modify: `PetroTrend.Backend/CLAUDE.md` (`AGENTS.md` only imports it)
- Modify: `README.md`

**Interfaces:**
- Consumes: the image built from Tasks 1-2.

- [ ] **Step 1: Point the smoke test at Postgres and add the new checks**

- `smoke-mongo` → `smoke-db` running `postgres:17` with `POSTGRES_DB=petrotrend`, `POSTGRES_USER=petrotrend`, `POSTGRES_PASSWORD=secret`; wait for `pg_isready` inside it before starting the app.
- App env: `SPRING_DATASOURCE_URL=jdbc:postgresql://smoke-db:5432/petrotrend`, `SPRING_DATASOURCE_USERNAME=petrotrend`, `SPRING_DATASOURCE_PASSWORD=secret` (replaces `SPRING_MONGODB_URI`); cleanup removes `smoke-db`.
- New: a second identical `POST /api/fuelPrices` returns `409`.
- New: `GET /api/fuelPrices/65f1c0ffee0000000000abcd` returns `404`.
- Update the header comment (`mongo:8` → `postgres:17`).

- [ ] **Step 2: Build the native image**

Run: `docker build -t petrotrend-backend:native PetroTrend.Backend`
Expected: build succeeds (needs ~8 GB RAM in Docker).

- [ ] **Step 3: Run the smoke test**

Run: `bash PetroTrend.Backend/scripts/smoke-test.sh petrotrend-backend:native`
Expected: `Smoke test passed for petrotrend-backend:native`. Most likely native breaks: Flyway not finding `db/migration/V1__create_fuel_prices.sql`, or reflection on `FuelPrice` for JDBC mapping - fix with a `RuntimeHintsRegistrar` in `NativeHints` for exactly the failing resource or type, then repeat steps 2-3.

- [ ] **Step 4: Update the docs**

`CLAUDE.md`: Project line (MongoDB → PostgreSQL, Spring Data JDBC, Flyway); `bootRun` comment and the compose paragraph (`postgres:17`, port `5432`, never `spring.datasource.url`); Testcontainers line (`postgres:17`); native paragraph ("Mongo mapping" → "JDBC mapping, Flyway migrations"); Architecture (`MongoTemplate` → `JdbcAggregateOperations`; `/search` uses relational `Criteria`; latest-per-fuel is a `DISTINCT ON` `@Query`); Uniqueness (unique index from Flyway V1, not `@CompoundIndex`/`auto-index-creation`; "Mongo is not transactional here" goes); Persistence details (`NUMERIC(6, 2)`, `@EnableJdbcAuditing` in `JdbcConfig`, ids are DB-generated UUIDs, schema changes only through a new Flyway migration); Conventions (repository is tested against Testcontainers Postgres with `@DataJdbcTest`, not with a mocked template).
`README.md`: badge (PostgreSQL 17), intro sentence, stack table row, Docker prerequisite, `bootRun` note, smoke test sentence (`postgres:17`), Deployment backend line (Neon instead of Azure DocumentDB).

- [ ] **Step 5: Commit (after the user approves)**

```bash
git add PetroTrend.Backend README.md
git commit -m "Run the smoke test against PostgreSQL and document the switch"
```

---

### Task 4: Production cutover to Neon (runbook - the user runs it, secrets never go through chat)

Steps 0-2 happen **before** the PR is merged: merging pushes a new `:latest`, and a replica that starts from zero could pull it while the app still has only the Mongo env.

- [ ] **Step 0: Pin the live revision to a fixed image**

```powershell
az containerapp show -n petrotrend-backend -g PetroTrend --query "properties.template.containers[0].image" -o tsv
```
If it ends in `:latest` on `ghcr.io/kamil-matusz/petrotrend-backend`, switch it to the `sha-<current main>` tag CI pushed for the last merge (`az containerapp update -n petrotrend-backend -g PetroTrend --image ghcr.io/kamil-matusz/petrotrend-backend:sha-<short sha>`). If it is still Docker Hub (`awahir/petrotrend-backend`), the merge cannot reach it - the GHCR switch from 2026-12-03 then happens in step 5 together with the Postgres env.
Expected: the image no longer ends in `:latest`.

- [ ] **Step 1: Create the Neon project**

Postgres 17, database `petrotrend`, region closest to Poland Central (AWS `eu-central-1` Frankfurt unless an Azure region near Poland is offered). Copy the **direct** (not pooled) connection details.
Expected: a JDBC URL of the form `jdbc:postgresql://ep-....neon.tech/petrotrend?sslmode=require`, plus user and password.

- [ ] **Step 2: Create the schema with the locally built native image**

The smoke test runs without TLS; this is the first run of the native image over `sslmode=require` and SCRAM, so it is done before anything is pushed.

```powershell
docker build -t petrotrend-backend:native PetroTrend.Backend
docker run --rm -e SPRING_DATASOURCE_URL="<jdbc url>" -e SPRING_DATASOURCE_USERNAME="<user>" -e SPRING_DATASOURCE_PASSWORD="<password>" petrotrend-backend:native
```
Expected: `Successfully applied 1 migration` and `Started PetroTrendApplication`; stop it with Ctrl+C. An SSL or authentication error here is a native-image gap - fix it on the branch, not in production.

- [ ] **Step 3: Merge the PR**

Expected: CI `docker` job green; GHCR has the new `latest` and `sha-<merge sha>` tags. Production is untouched (pinned in step 0).

- [ ] **Step 4: Export from the live (still Mongo) API** - Windows PowerShell 5.1, not `pwsh` 7, which turns date strings into `DateTime`

```powershell
$rows = Invoke-RestMethod "<old backend url>/api/fuelPrices"
$rows.Count
($rows | Where-Object { -not $_.createdAt }).Count
$rows | Select-Object fuelSymbol, currency, @{ n = 'price'; e = { $_.price.ToString([cultureinfo]::InvariantCulture) } }, date, source, createdAt | Export-Csv prices.csv -NoTypeInformation -Encoding UTF8
function Get-Latest($url) { Invoke-RestMethod "$url/api/fuelPrices/latest?fuelSymbols=ON,PB95,PB98,LPG" | Select-Object fuelSymbol, currency, @{ n = 'price'; e = { [double]$_.price } }, date, source, createdAt }
Get-Latest "<old backend url>" | ConvertTo-Json > latest-before.json
```
Expected: the second number is `0` (otherwise fill `createdAt` in the CSV before importing). Prices in `prices.csv` use a dot (`6.49`), never the Polish-locale comma - that is what the `InvariantCulture` column is for. From here until step 6, don't enter readings - they would stay in Mongo.

- [ ] **Step 5: Import and switch**

```powershell
docker run --rm -v "${PWD}:/data" postgres:17 psql "<postgres:// url from Neon>" -c "\copy fuel_prices (fuel_symbol, currency, price, date, source, created_at) FROM '/data/prices.csv' WITH (FORMAT csv, HEADER true, FORCE_NULL (source))"
```
Expected: `COPY <n>` with `n` equal to `$rows.Count`.

Then in `petrotrend-backend`, in one revision: image `ghcr.io/kamil-matusz/petrotrend-backend:sha-<merge sha>`; add secrets and env `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`; remove `SPRING_MONGODB_URI` and `SPRING_MONGODB_DATABASE`. Keep max replicas at 1 and min replicas at 0.
Expected: new revision healthy; `GET /actuator/health` → `UP`.

- [ ] **Step 6: Verify**

```powershell
Get-Latest "<backend url>" | ConvertTo-Json > latest-after.json
Compare-Object (Get-Content latest-before.json) (Get-Content latest-after.json)
```
Expected: no output. Prices are compared as numbers because Postgres returns `NUMERIC(6, 2)` with two decimals (`6.50`) where Mongo kept the sent scale (`6.5`). Then add one reading from the PWA quick-add page; it appears on the price sign. After the app has been idle >5 min, the first request still succeeds (Neon wakes up).

- [ ] **Step 7: Retire DocumentDB**

Keep `petrotrend-db` for one week as rollback (rollback = the image pinned in step 0 with the Mongo env restored; readings entered in between are lost). Then delete it, and update the `petrotrend-azure-hosting` memory.
