<div align="center">

<img src="PetroTrend.Frontend/public/favicon.svg" alt="PetroTrend logo" width="96" height="96">

# PetroTrend

[![CI](https://github.com/Kamil-Matusz/PetroTrend/actions/workflows/ci.yml/badge.svg)](https://github.com/Kamil-Matusz/PetroTrend/actions/workflows/ci.yml)
![Java 21](https://img.shields.io/badge/Java-21-orange?logo=openjdk)
![Spring Boot 4](https://img.shields.io/badge/Spring%20Boot-4.1-6DB33F?logo=springboot&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![MongoDB](https://img.shields.io/badge/MongoDB-8-47A248?logo=mongodb&logoColor=white)

Track fuel prices (ON, PB95, PB98, LPG) over time, with a dashboard styled after a roadside station price sign.

[Live demo](https://mango-desert-058d15b03.5.azurestaticapps.net/notowania) • [Features](#features) • [Getting started](#getting-started) • [API](#api) • [Deployment](#deployment)

</div>

<<<<<<< HEAD
| Directory | What it is | Stack |
|---|---|---|
| `PetroTrend.Backend` | REST API and data layer | Java 25, Spring Boot 4.1.1, MongoDB, Gradle 9.7.1 |
| `PetroTrend.Frontend` | User interface | React 19, TypeScript, Vite 8, react-router, recharts |
=======
PetroTrend is a full-stack app for recording fuel prices and seeing how they change. A Spring Boot REST API stores daily readings in MongoDB, and a React + TypeScript frontend shows them as a price sign, trend charts and a searchable table.
>>>>>>> 1ff858d844c7493ddffb79d1e7baa043eccdf644

## Features

<<<<<<< HEAD
- **JDK 25** (the backend uses a Gradle toolchain)
- **Docker** - required to run the backend and its tests; MongoDB starts automatically
- **Node.js 24** (the version used in CI)
=======
- **Dashboard**: current prices on a station-style price sign, plus a trend chart with four modes (level, index, spread, change) and a time range switch.
- **Records**: a table with server-side filtering, sorting and pagination. You can add, edit and delete readings and delete every reading in a date range.
- **Batch import**: send up to 20 readings in one request. A reading for a fuel, currency and day that already exists is overwritten.
- **Multi-currency**: prices can be stored in PLN, USD or EUR.
- **Accessible charts**: fuel colors and marker shapes stay distinguishable with common forms of color blindness and follow EN 16942 pump labeling.
- **OpenAPI docs**: the API is documented with an interactive Scalar UI.
>>>>>>> 1ff858d844c7493ddffb79d1e7baa043eccdf644

> [!NOTE]
> The user interface is in Polish. Code, identifiers and API are in English.

## Tech stack

| Directory | Purpose | Stack |
| --- | --- | --- |
| [`PetroTrend.Backend`](PetroTrend.Backend) | REST API and data layer | Java 21, Spring Boot 4.1, Spring Data MongoDB, MapStruct, Gradle |
| [`PetroTrend.Frontend`](PetroTrend.Frontend) | Web UI | React 19, TypeScript, Vite 8, React Router, Recharts |

## Getting started

### Prerequisites

- [JDK 21](https://adoptium.net/)
- [Docker](https://www.docker.com/), which runs MongoDB for local development and for the tests
- [Node.js](https://nodejs.org/) 22.12 or later (CI uses Node 24)

### Run the backend

```bash
cd PetroTrend.Backend
./gradlew bootRun
```

The API starts at `http://localhost:8080`. A MongoDB container (`mongo:8`) starts automatically from [`compose.yaml`](PetroTrend.Backend/compose.yaml), so you don't need to set up a database or a connection string.

> [!TIP]
> To use Testcontainers instead of Docker Compose, run `TestPetroTrendApplication.main` from the test sources.

### Run the frontend

```bash
cd PetroTrend.Frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The Vite dev server forwards `/api` requests to `http://localhost:8080`, so start the backend first. If the backend runs on a different address, set it in `.env.local`:

```bash
VITE_API_TARGET=http://localhost:8081
```

## Available commands

| Backend (`PetroTrend.Backend`) | Description |
| --- | --- |
| `./gradlew bootRun` | Run the API, starting MongoDB with Docker Compose |
| `./gradlew build` | Compile and run all tests |
| `./gradlew test --tests 'FuelPriceServiceTest'` | Run a single test class |

| Frontend (`PetroTrend.Frontend`) | Description |
| --- | --- |
| `npm run dev` | Start the dev server with hot reload on `:5173` |
| `npm run build` | Type-check and build for production into `dist/` |
| `npm run preview` | Serve the production build on `:4173` |
| `npm run lint` | Lint with oxlint |

> [!IMPORTANT]
> Backend tests start MongoDB with Testcontainers, so Docker must be running before you run `./gradlew build` or `./gradlew test`.

## API

All endpoints are under `/api/fuelPrices`. With the backend running, the interactive docs are at [`/scalar`](http://localhost:8080/scalar) and the OpenAPI spec is at [`/v3/api-docs`](http://localhost:8080/v3/api-docs).

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/` | All readings |
| `GET` | `/latest?fuelSymbols=ON,PB95` | Latest reading for each fuel and currency |
| `GET` | `/currentMonth` | Readings from the current month |
| `GET` | `/range?from=&to=` | Readings in a date range (`YYYY-MM-DD`) |
| `GET` | `/search` | Filtered, sorted and paginated readings |
| `GET` | `/{id}` | A single reading |
| `POST` | `/` | Create a reading |
| `POST` | `/batch` | Create or overwrite up to 20 readings |
| `PUT` | `/{id}` | Update a reading |
| `DELETE` | `/{id}` | Delete a reading |
| `DELETE` | `/range?from=&to=` | Delete every reading in a date range |

`/search` accepts the `fuelSymbol`, `currency`, `from` and `to` filters and the standard `page`, `size` and `sort` parameters. By default it returns 20 results sorted by `date,desc`. The page size is limited to 100, and you can sort by `date` or `price` only.

Example request body for `POST /api/fuelPrices`:

```json
{
  "fuelSymbol": "PB95",
  "currency": "PLN",
  "price": 6.49,
  "date": "2026-12-03",
  "source": "manual"
}
```

A price must be positive, with at most 4 digits before and 2 after the decimal point. The date can't be in the future. Each fuel, currency and day can have only one reading.

### Errors

Domain errors return an `ApiError` body. Its `reasonCode` is part of the API contract, and the frontend uses it to show localized messages.

| `reasonCode` | HTTP status |
| --- | --- |
| `FUEL_PRICE_NOT_FOUND` | 404 |
| `FUEL_PRICE_ALREADY_EXISTS` | 409 |
| `DUPLICATE_FUEL_PRICE_IN_BATCH` | 400 |
| `INVALID_DATE_RANGE` | 400 |
| `INVALID_SORT_PROPERTY` | 400 |

<<<<<<< HEAD
Reason codes are part of the API contract - a new domain error means an exception class, a new
code, a handler method in `GlobalExceptionHandler` and an entry in `src/lib/errors.ts`.

## Architecture

**Backend.** Layering is strict and one-way: `controllers → services → repositories`, with
MapStruct at the service boundary. Controllers never touch entities or `MongoTemplate`; services
never return entities. Simple date-window reads go through a declarative `@Query`, while `/search`
uses a Spring Data custom fragment (`FuelPriceRepositoryCustom` + `FuelPriceRepositoryImpl`) that
builds `Criteria` per non-null filter field.

**Frontend.** No state manager, no data-fetching library, no CSS framework, no component library.
`src/api/client.ts` is the only place that calls `fetch`, `src/hooks/useAsync.ts` is the entire
fetching strategy (no cache, no dedupe), and styling is hand-written CSS with design tokens in
`:root`. Dark theme only. The backend contract is mirrored by hand in three places
(`src/api/types.ts`, `src/lib/errors.ts`, and the validation in `PriceForm`) - nothing is
generated, so a backend DTO change means updating all of them.

Screens:

- **Dashboard** (`/`) - a pylon with current prices, a trend chart with four modes (level, index,
  spread, change) and a range switch, plus a shortlist of recent readings.
- **Records** (`/notowania`) - a table backed by `/search` with filters, sorting and pagination,
  plus create, edit and delete.

Fuel colours and marker shapes (`src/lib/fuel.ts`) are picked for protanopia/deuteranopia
separation and follow EN 16942 pump labelling - series identity never rests on colour alone.

All user-facing copy is Polish; code and identifiers are English.

## Tests and CI

Backend: JUnit 5 with AssertJ and Mockito, `@WebMvcTest` for controllers, Testcontainers
(`mongo:latest`) for the Spring context. Docker must be running.

Everything runs from one workflow, `.github/workflows/ci.yml`. Two independent jobs gate every push
and every PR to `main`: `backend` (`./gradlew build` on Temurin 25, test report uploaded as an
artifact on failure) and `frontend` (`npm ci`, `npm run lint`, `npm run build` on Node 24). Each
unlocks a delivery job: `docker` builds the backend image on every PR and on `main`, but pushes it
to GitHub Container Registry from `main` only, and
`deploy_frontend` ships the frontend to Static Web Apps - production from `main`, a preview
environment from a PR.

The `docker` job builds a GraalVM native image, and the tests above run on the JVM, so it runs
`PetroTrend.Backend/scripts/smoke-test.sh` against the fresh image - on a PR as a gate, on `main`
before pushing that same image (it is built once, not rebuilt for the push): a throwaway
`mongo:8`, then a create, `/latest`, `/search`, a rejected invalid body, `/v3/api-docs` and
`/scalar`. A native image can build cleanly and still fail at runtime on missing reflection
metadata, which only this catches. Run it locally the same way:

```bash
docker build -t petrotrend-backend:native PetroTrend.Backend
bash PetroTrend.Backend/scripts/smoke-test.sh petrotrend-backend:native
```

The native build needs about 8 GB of RAM in Docker. Both base images in the `Dockerfile` are pinned
by digest, and `.github/dependabot.yml` opens a weekly PR when either moves - that PR runs the
smoke test like any other.

=======
>>>>>>> 1ff858d844c7493ddffb79d1e7baa043eccdf644
## Deployment

A single workflow, [`.github/workflows/ci.yml`](.github/workflows/ci.yml), builds and tests both projects on every push and on every pull request to `main`. It then deploys them:

- **Frontend**: deployed to [Azure Static Web Apps](https://learn.microsoft.com/azure/static-web-apps/). Pushes to `main` go to production, and each pull request gets its own preview environment.
- **Backend**: on `main`, a Docker image is built from the [`Dockerfile`](PetroTrend.Backend/Dockerfile) and pushed to Docker Hub. It runs on Azure Container Apps with an Azure DocumentDB (MongoDB-compatible) database.

In production, the frontend and backend are on different domains, so two settings are required:

| Setting | Where | Value |
| --- | --- | --- |
| `VITE_API_BASE_URL` | GitHub repository variable | The backend's full base URL, for example `https://<backend-host>/api`. It is added to the frontend at build time. |
| `PETROTREND_CORS_ALLOWED_ORIGINS` | Backend environment | The Static Web Apps URL, for example `https://<swa-host>` |

> [!WARNING]
> If `VITE_API_BASE_URL` is missing when the frontend is built, the frontend sends API requests to the Static Web App instead of the backend, and they fail with 404.

## Project documentation

<<<<<<< HEAD
`vars.*` and `secrets.*` are separate lists behind one *Secrets and variables* page, and a name
present in the wrong tab expands to an empty string with nothing said about it in the log - hence
the fallback. A backend base URL belongs in *Variables*: Vite inlines it into the bundle either
way, and a secret only masks it in build logs.

The backend runs on Azure Container Apps (`petrotrend-backend`, resource group `PetroTrend`, Poland
Central) from the `ghcr.io/kamil-matusz/petrotrend-backend` image that `ci.yml` pushes to GitHub
Container Registry with the workflow's own `GITHUB_TOKEN` (no registry secrets) - a GraalVM
native executable on `distroless/base`, so a replica woken from zero starts Spring in a fraction of
a second (local `bootRun` and the tests stay on the JVM) - against an
Azure DocumentDB / Cosmos DB for MongoDB vCore database. Because the two run on different origins
there is no `/api` proxy in production: the frontend calls the absolute `VITE_API_BASE_URL`
(inlined at build time by Vite), and the backend must allow the Static Web Apps origin through
`petrotrend.cors.allowed-origins` - as an env var that is
`PETROTREND_CORS_ALLOWED_ORIGINS=https://<swa-host>`. Without the variable the bundle keeps the
relative `/api` and the calls hit the Static Web App itself, so `/api/*` is in the fallback's
`exclude`: they then fail as a plain 404 instead of as `index.html` parsed as JSON. Client-side
routes need `PetroTrend.Frontend/public/staticwebapp.config.json`; without its `navigationFallback`
a deep link like `/notowania` returns 404.

GHCR creates the package as **private** on its first push, even from a public repository, so
Container Apps could not pull it anonymously. Set it to public once under *Package settings →
Change visibility*; otherwise give the container app a registry login of `ghcr.io` with a classic
PAT that has `read:packages`.

## AI agent documentation

Each subproject has its own `CLAUDE.md` (with an `AGENTS.md` pointing at it) covering rules,
conventions and pitfalls - read it before making changes. Anything crossing the HTTP boundary
requires reading both.
=======
Each subproject has a `CLAUDE.md` file (`AGENTS.md` points to it) that describes its architecture, conventions and common pitfalls. Read it before you make changes. For a change that affects both the API and the UI, read both files.
>>>>>>> 1ff858d844c7493ddffb79d1e7baa043eccdf644
