# 🌍 EcoPulse

> **Planetary Health & Climate Vulnerability Index** — an interactive dashboard for exploring how climate change and environmental stress are reshaping life on Earth.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-14.2-000000.svg)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178c6.svg)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14%2B-336791.svg)](https://www.postgresql.org/)
![Status: Active](https://img.shields.io/badge/status-active-brightgreen.svg)

---

## ✨ What is EcoPulse?

EcoPulse turns environmental datasets into a single, explorable picture of planetary
health. It merges **live and curated indicators** with **real-time simulations** so you can
both *read* the data and *watch* the dynamics unfold on a stylised world map.

- **Climate Vulnerability Index (CVI)** — a composite, normalised score (0–100) blending six
  stress signals into one comparable number per country.
- **Interactive choropleth & globe** — click any country to drill into its full profile.
- **Time-series explorer** — chart decades of change for any metric.
- **Live simulations** — artistic, canvas-based models of wildfire spread and emergency
  resource routing, rendered as the dashboard's signature "flow" visuals.

---

## 🧭 Features

| Feature | Description |
| --- | --- |
| **Country Profiles** | Per-country breakdown of every CVI component with derived context. |
| **CVI Choropleth** | Colour-graded world map of vulnerability from `0` (resilient) to `100` (fragile). |
| **Metric Explorer** | Switch between heat mortality, air pollution, malaria/dengue, sea-level rise, CO₂, renewables, and more. |
| **Time-Series Charts** | Recharts-powered line views with single-year and multi-year modes. |
| **Wildfire Simulation** | Wind-driven cellular fire spread with smoke and ember bloom. |
| **Resource Routing** | Dijkstra shortest-path delivery routing across a hazard grid with animated convoy. |

---

## 🛠 Tech Stack

| Layer | Choice |
| --- | --- |
| **Framework** | [Next.js 14](https://nextjs.org/) (App Router, React Server Components) |
| **Language** | [TypeScript 5.5](https://www.typescriptlang.org/) |
| **UI** | React 18, [Tailwind CSS 3.4](https://tailwindcss.com/), [lucide-react](https://lucide.dev/) |
| **Maps** | [react-simple-maps 3](https://www.react-simplemaps.io/) + [topojson-client](https://github.com/topojson/topojson-client) |
| **Charts** | [Recharts 2.12](https://recharts.org/) |
| **Database** | [PostgreSQL](https://www.postgresql.org/) via [`pg`](https://node-postgres.com/) |
| **Ingestion** | Node script driven by a config array of sources |

---

## 📁 Project Structure

```text
ecopulse/
├── app/                          # Next.js App Router
│   ├── api/
│   │   ├── country/route.ts      # GET /api/country?iso= → country profile
│   │   ├── cvi/route.ts          # GET /api/cvi        → computed CVI choropleth
│   │   └── metrics/route.ts      # GET /api/metrics?slug=&years= → choropleth / series
│   ├── layout.tsx                # Root layout + global Tailwind styles
│   └── page.tsx                  # Server component; builds metric slugs, mounts dashboard
├── components/
│   ├── EcoDashboard.tsx          # World map + sidebar + country profile + simulations
│   ├── WildfireSimulation.tsx    # Canvas cellular-automaton wildfire spread
│   └── ResourceRouting.tsx       # Canvas Dijkstra resource-routing simulation
├── lib/
│   ├── centroids.json            # Country centroid coordinates [lat, lng]
│   ├── cvi.ts                    # CVI component weights + computeCvi / computeCountryProfile
│   ├── iso.ts                    # ISO 3166 (alpha-2 / alpha-3 / numeric) helpers
│   └── metrics.ts                # Metric registry (METRICS, METRICS_BY_SLUG)
├── scripts/
│   └── ingest.js                 # Config-driven ingestion → environmental_metrics table
├── sql/
│   └── schema.sql                # PostgreSQL schema (locations, environmental_metrics, metric_slugs)
├── utils/
│   └── db.js                     # pg connection pool (DATABASE_URL)
├── .env.example                  # Environment template (committed)
├── .gitignore
├── next.config.js
├── postcss.config.js
├── tailwind.config.js
├── tsconfig.json
└── package.json
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** ≥ 18
- **PostgreSQL** ≥ 14
- A database named `ecopulse`

### 1. Install dependencies

```bash
npm install
```

### 2. Configure the environment

```bash
cp .env.example .env
```

Edit `.env` and set your connection string:

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/ecopulse
```

> `.env` is git-ignored. Never commit real credentials.

### 3. Create the database schema

```bash
psql "$DATABASE_URL" -f sql/schema.sql
```

This creates:

- `locations` — countries with ISO codes and centroid coordinates.
- `environmental_metrics` — the slug-based fact table (`iso_code`, `year`, `value`).
- `metric_slugs` — a view of every available metric slug.

### 4. Ingest data

```bash
npm run ingest
```

The ingestion script reads its `SOURCES` array (in `scripts/ingest.js`) and loads each
source's rows into `environmental_metrics`. To load only specific sources:

```bash
INGEST_SOURCES=co2,renewables npm run ingest
```

Each ingested row follows the shape:

```ts
type Row = {
  iso_code: string;   // alpha-3
  name: string;
  lat: number;
  lon: number;
  year: number;
  value: number;
};
```

### 5. Run the app

```bash
npm run dev
```

Open <http://localhost:3000>.

---

## 🌐 API Reference

All endpoints are JSON and read from PostgreSQL.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/metrics?slug=<slug>&years=1` | Choropleth values for a metric (`years=1`) or a time-series (`years=all`). |
| `GET` | `/api/cvi` | Computed Climate Vulnerability Index per country (choropleth data). |
| `GET` | `/api/country?iso=<ISO>` | Full per-country profile (any of alpha-2 / alpha-3 / numeric). |

### CVI components

The Climate Vulnerability Index blends six normalised signals. Five act as **risk
amplifiers** (higher = more vulnerable); one acts as a **buffer** (higher = more resilient):

| Component | Direction |
| --- | --- |
| `heat_mortality` | higher → worse |
| `air_pollution_deaths` | higher → worse |
| `malaria_dengue` | higher → worse |
| `sea_level_rise` | higher → worse |
| `co2_emissions` | higher → worse |
| `renewable_share` | higher → better |

---

## 🎨 Simulations

Both simulations are lightweight, dependency-free `<canvas>` models that paint the
dashboard's signature "flow" aesthetic.

### Wildfire Simulation

A wind-driven cellular automaton on a 72×44 grid (14 px cells). Cells ignite stochastically
(`IGNITE_PROB = 0.22`) and spread to neighbours (`SPREAD_PROB = 0.34`) along a wind vector
`{dx: 0.6, dy: -0.35}`, burning for `BURN_DURATION = 14` ticks. Fire is drawn as additive
blobs with a smoke layer and vignette.

### Resource Routing

A 64×40 grid (16 px cells) where a Dijkstra solver finds the shortest 8-neighbour path from
a depot to a forward hub through a hazard field. The path is animated as flowing dashes with
a pulsing convoy orb.

---

## 🤝 Contributing

Contributions are welcome! Fork the repo, create a feature branch, and open a pull request.
Please run `npm run lint` and `npx tsc --noEmit` before submitting.

---

## 📄 License

Released under the **MIT License** — see the [LICENSE](LICENSE) file for details.

<p align="center">
  <sub>Built for a healthier planet. 🌱</sub>
</p>
