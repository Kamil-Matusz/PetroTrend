# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

PetroTrend backend - a fuel price tracking REST API. Spring Boot 4.1.1 on Java 25, PostgreSQL 17 (Spring Data JDBC + Flyway), Gradle 9.7.1 wrapper. Single domain aggregate: `FuelPrice`.

## Commands

```bash
./gradlew build                                                           # compile + test
./gradlew test                                                            # all tests
./gradlew test --tests 'FuelPriceServiceTest'                             # single class
./gradlew test --tests 'FuelPriceServiceTest.currentMonthQueriesFirstAndLastDayOfCurrentMonth'   # single test
./gradlew bootRun                                                         # run app (auto-starts PostgreSQL via compose.yaml)
```

There is no linter configured - `build` (with `-Amapstruct.unmappedTargetPolicy=ERROR`) is the gate.

Docker must be running for both `bootRun` and `test`:
- `bootRun` uses `spring-boot-docker-compose` (declared `developmentOnly`) to start `compose.yaml`'s `postgres:17` and inject the connection details. `compose.yaml` exposes `5432` without a fixed host port on purpose - the URL is discovered, never configured, so don't add `spring.datasource.url` to `application.yaml`. Production passes it as `SPRING_DATASOURCE_URL` / `_USERNAME` / `_PASSWORD` (Neon, direct endpoint - not `-pooler`, Flyway's locking does not belong behind PgBouncer).
- Tests use Testcontainers (`TestcontainersConfiguration`, `postgres:17`) via `@ServiceConnection`.
- `TestPetroTrendApplication.main` runs the app locally against a Testcontainers PostgreSQL instead of compose.

**Production runs a GraalVM native image, the tests run on the JVM.** The `Dockerfile` builds it with `nativeCompile` (Spring AOT + `native-image`, ~8 GB RAM, a few minutes). Code that passes `./gradlew build` can still fail only in the native image: reflection, dynamic proxies, classpath resources or `@Conditional`/profile logic that Spring AOT evaluates at build time. After touching serialization, JDBC mapping, repository queries, Flyway migrations, new libraries or resources, check the image:

```bash
docker build -t petrotrend-backend:native .
bash scripts/smoke-test.sh petrotrend-backend:native
```

CI runs the same smoke test on every PR and before pushing from `main`. Extend `scripts/smoke-test.sh` when adding an endpoint whose shape differs from the ones it covers; fix native gaps with a `RuntimeHintsRegistrar` for exactly the failing type.

## API surface

`/api/fuelPrices` - `GET` (all), `GET /latest?fuelSymbols=` (defaults to `ON,PB95`), `GET /currentMonth`, `GET /range?from=&to=`, `GET /search`, `GET /{id}`, `POST`, `POST /batch` (several fuels at once, 200), `PUT /{id}`, `DELETE /{id}`, `DELETE /range?from=&to=` (bulk, 204).
OpenAPI JSON at `/v3/api-docs`, Scalar UI at `/scalar`. Actuator is on the classpath.

## Architecture

Layering is strict and one-way: `controllers → services → repositories`, with MapStruct at the service boundary. Controllers never touch entities or `JdbcAggregateOperations`; services never return entities.

**Mapping (MapStruct).** `FuelPriceMapper` is generated with `defaultComponentModel=spring` and `unmappedTargetPolicy=ERROR` (set as compiler args in `build.gradle`). Adding a field to `FuelPrice` or a DTO breaks the build until every target property is mapped or explicitly `@Mapping(ignore = true)`. Note the method names are counter-intuitive: `convertToDto(FuelPriceRequest)` returns a **`FuelPrice` entity**; `convertToEntity(request, @MappingTarget entity)` updates in place for `PUT`.

**Search vs. the other reads.** Two distinct query paths:
- Fixed reads are SQL `@Query` methods on `FuelPriceRepository`: the date windows, and `findLatestPerFuel`, a `DISTINCT ON (fuel_symbol, currency)` ordered by `date DESC, created_at DESC`.
- `search` is a Spring Data custom fragment: `FuelPriceRepositoryCustom` + package-private `FuelPriceRepositoryImpl`, composed into `FuelPriceRepository` by inheritance. The `Impl` suffix and matching base name are what let Spring Data find it - renaming either breaks wiring silently. It builds a relational `Criteria` per non-null filter field, runs it through `JdbcAggregateOperations.findAll(query, type, pageable)` (which skips the count query on a partial first page) and appends `id` as the last sort key - many readings share a date or price, and without a unique last key Postgres may order ties differently per page, repeating some readings and skipping others.

**Uniqueness.** Enforced by the unique index `fuel_prices_fuel_symbol_currency_date_key` on `(fuel_symbol, currency, date DESC)` from Flyway `V1`; Postgres `23505` reaches the service as `DuplicateKeyException`. On the single-item `POST` there is no pre-read check - `FuelPriceService.save` catches `DuplicateKeyException` and rethrows `FuelPriceAlreadyExistsException`. Keep that pattern rather than adding an `existsBy` lookup.

**`POST /batch` is the one exception, and it upserts.** The two endpoints deliberately disagree: a batch entry whose (fuel, currency, day) already exists **overwrites** that reading instead of answering `409`, so a whole pylon can be re-entered after a typo. That needs the only pre-read in the codebase - `findByFuelSymbolAndCurrencyAndDate`, served by the same unique index. The overwrite goes through `FuelPriceMapper.convertToEntity` on the loaded row, so `id` and `createdAt` survive. `FuelPriceBatchResponse` keeps `created` and `updated` apart precisely so an overwrite is never silent, and `FuelPriceValidator.validateNoDuplicates` rejects a payload that repeats a key (`DUPLICATE_FUEL_PRICE_IN_BATCH`, 400) - otherwise the last entry would quietly win. The `save` catch still stands for the read-then-write race.

**Sorting is whitelisted.** `FuelPriceValidator.SORTABLE_PROPERTIES` (`date`, `price`) is validated against the incoming `Pageable`; anything else throws `InvalidSortPropertyException`. Add new sortable fields there, not just in the index. Page size is capped by `spring.data.web.pageable.max-page-size: 100`; `/search` defaults to `size=20, sort=date,desc`.

**CORS.** `WebConfig` maps `/api/**` and takes its allowed origins from
`petrotrend.cors.allowed-origins` (comma-separated, defaults to the two Vite dev ports). Deployed
frontends on another origin are added there - as an env var, `PETROTREND_CORS_ALLOWED_ORIGINS` -
never by hardcoding a host or widening the mapping.

**Errors.** Every domain exception extends `BaseRuntimeException(message, reasonCode)` and carries a stable `reasonCode` constant (e.g. `FUEL_PRICE_NOT_FOUND`). `GlobalExceptionHandler` (`@RestControllerAdvice`) maps each to an HTTP status and funnels it through the static `RootController.handleException` into `ApiError`, which pulls `reasonCode` off the exception. A new domain error means: exception class + reason code + one handler method. Clients depend on `reasonCode`, so treat existing codes as API contract.

**Persistence details.** The schema belongs to Flyway (`src/main/resources/db/migration`): any column, index or new enum value (the `CHECK` constraints list them) means a new `V<n>__*.sql`, never an edit to an applied one. `price` is `BigDecimal` stored as `NUMERIC(6, 2)` - never widen it to `double`. Ids are `UUID`s generated by the database (`gen_random_uuid()`); the API carries them as strings, and `FuelPriceService` treats an id that is not a UUID as not found (404). `createdAt` is set by `@CreatedDate`, enabled by `@EnableJdbcAuditing` in `JdbcConfig`, and ignored in all mappings. `JdbcConfig` also declares the `JdbcDialect` bean - Boot would detect it over a connection, which the AOT build (`processAot`, part of `build`) does not have. Dates are `LocalDate` (`DATE`), audit timestamps are `Instant` (`TIMESTAMPTZ`).

## Conventions

- Records for all DTOs (`FuelPriceRequest`/`Response`/`Filter`); Lombok (`@Data @Builder`) only for the entity; `@RequiredArgsConstructor` for constructor injection - no field injection, no `@Autowired` in main code.
- `final` on locals, parameters, and injected fields throughout main code. Match it.
- Validation lives on `FuelPriceRequest` via Jakarta annotations; cross-field rules (date ranges) live in the service.
- Tests use `//given` / `//when` / `//then` section comments in every test method - keep this. AssertJ + Mockito; `@WebMvcTest` + `@MockitoBean` for controllers, `@ExtendWith(MockitoExtension.class)` for services; the repository (SQL queries and the `search` fragment) is tested against Testcontainers PostgreSQL in `FuelPriceRepositoryTest` (`@DataJdbcTest`, importing `TestcontainersConfiguration` and `JdbcConfig`).
- Test names are full sentences describing behaviour, e.g. `searchDefaultsToDateDescendingPageSizeTwenty`.
- `HELP.md` is Spring Initializr boilerplate and is gitignored - don't maintain it.
