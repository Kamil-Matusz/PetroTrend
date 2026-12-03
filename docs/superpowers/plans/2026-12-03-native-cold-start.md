# Native Cold Start Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the backend as a GraalVM native image, gated in CI by a smoke test, and tell users in the UI when the backend is waking up.

**Architecture:** The `Dockerfile` builds the native executable with `native-image-community:21` and copies it into `distroless/base`. One smoke script (`PetroTrend.Backend/scripts/smoke-test.sh`) runs an image next to `mongo:8` and calls key endpoints; CI runs it between building and pushing. Frontend `Loading` adds a hint after 3 s.

**Tech Stack:** Java 21, Spring Boot 4.1.1, Gradle 9.7.1, GraalVM Native Build Tools, Docker/buildx, GitHub Actions, React 19.

**Spec:** `docs/superpowers/specs/2026-12-03-native-cold-start-design.md`

## Global Constraints

- Java stays at 21; Spring Boot stays at 4.1.1.
- Local dev unchanged: `./gradlew bootRun` and `./gradlew build` keep running on the JVM; no local GraalVM install required.
- No API or contract change.
- User-facing copy Polish, code and identifiers English.
- Mongo connection property is `spring.mongodb.*` (env `SPRING_MONGODB_URI`), never `SPRING_DATA_MONGODB_URI`.
- Commits only after the user approves them (user's global rule); work on a branch, not `main`.
- Gradle needs `JAVA_HOME` pointed at `~/.jdks/temurin-21.0.12` locally (java is not on PATH).

## Review Focus

- `/search` returns `PagedModel` - Jackson serialization of it in native is the most likely runtime break; smoke test calls it (Task 1).
- Scalar/springdoc static resources and `/v3/api-docs` under native; smoke test calls `/v3/api-docs` (Task 1).
- Bean Validation error path (400 with Spring's error shape) under native; smoke test POSTs an invalid body (Task 1).
- `DECIMAL128` price and `LocalDate` round-trip through Mongo converters; smoke test asserts the posted price comes back from `/latest` (Task 1).
- A slow backend leaves the `Loading` hint visible and it must disappear once data arrives (unmount clears the timer) (Task 3).

---

### Task 1: Native image build + smoke test script

**Files:**
- Create: `PetroTrend.Backend/scripts/smoke-test.sh`
- Modify: `PetroTrend.Backend/build.gradle` (plugins block)
- Modify: `PetroTrend.Backend/Dockerfile` (whole file)
- Create if needed: `PetroTrend.Backend/src/main/java/com/petrotrend/PetroTrend/config/NativeHints.java`

**Interfaces:**
- Produces: `scripts/smoke-test.sh <image>` - exit 0 when all checks pass, non-zero otherwise; prints the `Started PetroTrendApplication in …` log line. Used by Task 2.

- [ ] **Step 1: Write `scripts/smoke-test.sh`**

`#!/usr/bin/env bash`, `set -euo pipefail`, one arg = image. Behaviour:
- create network `petrotrend-smoke`; run `mongo:8` as `smoke-mongo` (no auth); run the image as `smoke-app` with `-p 18080:8080 -e SPRING_MONGODB_URI=mongodb://smoke-mongo:27017/petrotrend`; `trap` removes both containers and the network on exit.
- poll `http://localhost:18080/actuator/health` until it contains `"UP"`, max 60 s, else dump `docker logs smoke-app` and exit 1.
- print `docker logs smoke-app | grep 'Started PetroTrendApplication'`.
- checks (each `curl -fsS`, failing the script on non-2xx unless stated):
  1. `POST /api/fuelPrices` with `{"fuelSymbol":"PB95","currency":"PLN","price":6.49,"date":"<yesterday>","source":"smoke"}` → 201
  2. `GET /api/fuelPrices/latest?fuelSymbols=PB95` → body contains `6.49`
  3. `GET /api/fuelPrices/search?fuelSymbol=PB95` → body contains `"page"` and `6.49`
  4. `POST /api/fuelPrices` with `{"fuelSymbol":"PB95"}` → status exactly 400 (use `-o /dev/null -w '%{http_code}'`, no `-f`)
  5. `GET /v3/api-docs` → body contains `PetroTrend API`
  6. `GET /scalar` → 200

- [ ] **Step 2: Validate the script against the current JVM image**

Run: `docker build -t petrotrend-backend:jvm PetroTrend.Backend && bash PetroTrend.Backend/scripts/smoke-test.sh petrotrend-backend:jvm`
Expected: exit 0, all six checks pass. (Proves the script is right before native enters.)

- [ ] **Step 3: Add the plugin and rewrite the Dockerfile**

- `build.gradle`: add `id 'org.graalvm.buildtools.native' version '<latest compatible with Boot 4.1>'` to `plugins`.
- `Dockerfile`: build stage `FROM ghcr.io/graalvm/native-image-community:21`, keep the dependency-caching layer, then `./gradlew --no-daemon nativeCompile -x test`; runtime stage `FROM gcr.io/distroless/base-debian12:nonroot`, `COPY --from=build /src/build/native/nativeCompile/PetroTrend /app/petrotrend`, `EXPOSE 8080`, `ENTRYPOINT ["/app/petrotrend"]`. (Check the executable name in `build/native/nativeCompile/`.)

- [ ] **Step 4: Build native and run the smoke test**

Run: `docker build -t petrotrend-backend:native PetroTrend.Backend && bash PetroTrend.Backend/scripts/smoke-test.sh petrotrend-backend:native`
Expected: exit 0; the `Started … in` line shows under 1 s. Docker Desktop needs ≥ 8 GB RAM for `native-image`.

- [ ] **Step 5: Fix any native failures with targeted hints**

Only if Step 4 fails: add `NativeHints implements RuntimeHintsRegistrar` registered via `@ImportRuntimeHints(NativeHints.class)` on `PetroTrendApplication`, covering only the types or resources named in the failure. Rerun Step 4 until green.

- [ ] **Step 6: JVM gate still green**

Run: `cd PetroTrend.Backend && JAVA_HOME=~/.jdks/temurin-21.0.12 ./gradlew build`
Expected: BUILD SUCCESSFUL.

- [ ] **Step 7: Commit (after user approval)**

`git add PetroTrend.Backend/build.gradle PetroTrend.Backend/Dockerfile PetroTrend.Backend/scripts/smoke-test.sh [NativeHints.java, PetroTrendApplication.java]` - `feat(backend): build GraalVM native image with smoke test`

---

### Task 2: CI gate + README

**Files:**
- Modify: `.github/workflows/ci.yml` (job `docker`)
- Modify: `README.md` (Tests and CI, Deployment)

**Interfaces:**
- Consumes: `PetroTrend.Backend/scripts/smoke-test.sh <image>` from Task 1.

- [ ] **Step 1: Split build and push in the `docker` job**

- add `timeout-minutes: 30` to the job.
- first `docker/build-push-action@v7` step: same `context`, `load: true`, `push: false`, `tags: petrotrend-backend:smoke`, `cache-from/to: type=gha`.
- step `Smoke test`: `bash PetroTrend.Backend/scripts/smoke-test.sh petrotrend-backend:smoke`.
- existing push step stays after it (unchanged; reuses the gha cache).

- [ ] **Step 2: Update README**

Tests and CI: `docker` builds a native image and runs `scripts/smoke-test.sh` before pushing. Deployment: the image is a GraalVM native executable on distroless; local `bootRun` stays on the JVM; run the smoke test locally with `bash PetroTrend.Backend/scripts/smoke-test.sh <image>`.

- [ ] **Step 3: Verify on a branch push**

The `docker` job is gated to `main`, so on the PR only `backend`/`frontend` run; Task 1 Step 4 already proved the script locally. After merge, watch the `main` run.
Expected: `Smoke test` green, image pushed, and after Container Apps picks it up, its log shows `Started PetroTrendApplication in` under 1 s.

- [ ] **Step 4: Commit (after user approval)**

`ci: smoke-test native image before pushing`

---

### Task 3: "Server is waking up" hint in `Loading`

**Files:**
- Modify: `PetroTrend.Frontend/src/components/States.tsx` (`Loading`)
- Modify: `PetroTrend.Frontend/src/components/States.css`

**Interfaces:**
- `Loading({ label }: { label?: string })` - signature unchanged.

- [ ] **Step 1: Implement**

In `Loading`: `const [slow, setSlow] = useState(false)`; `useEffect` sets a 3000 ms `setTimeout(() => setSlow(true))`, cleared on unmount. When `slow`, render below the label `<p className="state__text state__hint">Serwer budzi się po przerwie, to potrwa kilka sekund.</p>`. CSS `.state__hint`: smaller (13px), same `--vapour` colour.

- [ ] **Step 2: Lint and build**

Run: `cd PetroTrend.Frontend && npm run lint && npm run build`
Expected: no errors.

- [ ] **Step 3: Check it in the browser against a slow API**

Start a stub on :8099 that answers every request after 6 s with `[]` (one-liner `node -e` with `http.createServer`), run the dev server with `VITE_API_TARGET=http://localhost:8099`, open `/`.
Expected: "Odczyt aktualnych cen…" first, the hint appears after ~3 s, both disappear when the stub answers.

- [ ] **Step 4: Commit (after user approval)**

`feat(frontend): tell users when the backend is waking up`
