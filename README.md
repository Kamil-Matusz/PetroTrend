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

PetroTrend is a full-stack app for recording fuel prices and seeing how they change. A Spring Boot REST API stores daily readings in MongoDB, and a React + TypeScript frontend shows them as a price sign, trend charts and a searchable table.

## Features

- **Dashboard**: current prices on a station-style price sign, plus a trend chart with four modes (level, index, spread, change) and a time range switch.
- **Records**: a table with server-side filtering, sorting and pagination. You can add, edit and delete readings and delete every reading in a date range.
- **Batch import**: send up to 20 readings in one request. A reading for a fuel, currency and day that already exists is overwritten.
- **Multi-currency**: prices can be stored in PLN, USD or EUR.
- **Accessible charts**: fuel colors and marker shapes stay distinguishable with common forms of color blindness and follow EN 16942 pump labeling.
- **OpenAPI docs**: the API is documented with an interactive Scalar UI.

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

Each subproject has a `CLAUDE.md` file (`AGENTS.md` points to it) that describes its architecture, conventions and common pitfalls. Read it before you make changes. For a change that affects both the API and the UI, read both files.
