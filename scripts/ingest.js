// scripts/ingest.js
// ============================================================
// EcoPulse data ingestion pipeline.
//
// A single, config-driven script. To add a new data source you only append
// an object to the SOURCES array below — no schema change required, because
// every metric lands in the generic `environmental_metrics` table keyed by
// `metric_slug`.
//
// Each source config:
//   {
//     slug:      string  -> metric_slug written to the DB
//     url:       string? -> endpoint fetched with native fetch.
//                          Omit (falsy) when parseData performs its own fetches.
//     parseData: (raw) => Row[] | Promise<Row[]>   -> transform raw payload
//   }
//
// Row shape returned by parseData:
//   { iso_code, name, lat, lon, year, value }
//
// Run:  node scripts/ingest.js
//       INGEST_SOURCES=co2_emissions,nasa_climate_events node scripts/ingest.js
// ============================================================

require("dotenv").config();
const { Pool } = require("pg");
const fs = require("fs");
const path = require("path");

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// ------------------------------------------------------------
// Fetch cache so the large OWID CSVs are downloaded only once even
// though several metrics parse different columns from the same file.
// ------------------------------------------------------------
const fetchCache = new Map();
// Some hosts (e.g. NASA GISS) reject requests without a browser-like UA.
const FETCH_HEADERS = { "User-Agent": "Mozilla/5.0 (EcoPulse data pipeline)" };

async function getRaw(url) {
  if (fetchCache.has(url)) return fetchCache.get(url);
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const resp = await fetch(url, { headers: FETCH_HEADERS });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
      const text = await resp.text();
      let raw;
      try {
        raw = JSON.parse(text);
      } catch {
        raw = text; // CSV / non-JSON payloads fall through as text
      }
      fetchCache.set(url, raw);
      return raw;
    } catch (e) {
      lastErr = e;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw lastErr;
}

// ------------------------------------------------------------
// Reusable parsers
// ------------------------------------------------------------

// Parse a "Year,iso_code,name,value" style CSV file from /data and emit rows.
function parseCuratedCsv(file) {
  const full = path.join(__dirname, "..", "data", file);
  if (!fs.existsSync(full)) {
    console.error(`  ✗ curated: missing ${file}`);
    return [];
  }
  const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(",");
  const iIso = header.indexOf("iso_code");
  const iName = header.indexOf("name");
  const iYear = header.indexOf("year");
  const iVal = header.indexOf("value");
  if ([iIso, iName, iYear, iVal].some((i) => i < 0)) return [];
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const f = line.split(",");
    const year = parseInt(f[iYear], 10);
    const val = parseFloat(f[iVal]);
    if (!f[iIso]) continue;
    if (isNaN(year) || isNaN(val)) continue;
    rows.push({
      iso_code: f[iIso],
      name: f[iName],
      lat: null,
      lon: null,
      year,
      value: val,
    });
  }
  return rows;
}

// Generic OWID CSV column extractor (per country, ISO alpha-3).
function parseOwidColumn(raw, columnChoices, { minYear = 2015, maxPoints = 0 } = {}) {
  if (typeof raw !== "string") return [];
  const lines = raw.split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(",");
  const iIso = header.indexOf("iso_code");
  const iCountry = header.indexOf("country");
  const iYear = header.indexOf("year");
  const choices = Array.isArray(columnChoices) ? columnChoices : [columnChoices];
  let iCol = -1;
  for (const c of choices) {
    const idx = header.indexOf(c);
    if (idx >= 0) {
      iCol = idx;
      break;
    }
  }
  if ([iIso, iCountry, iYear, iCol].some((i) => i < 0)) return [];
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (rows.length >= maxPoints && maxPoints > 0) break;
    if (!line.trim()) continue;
    const f = line.split(",");
    const iso = f[iIso];
    const year = parseInt(f[iYear], 10);
    const val = parseFloat(f[iCol]);
    if (!iso || iso.startsWith("OWID")) continue; // skip aggregates
    if (isNaN(year) || year < minYear) continue;
    if (isNaN(val)) continue;
    rows.push({
      iso_code: iso,
      name: f[iCountry],
      lat: null,
      lon: null,
      year,
      value: val,
    });
  }
  return rows;
}

// EONET point-events -> one World row per year, individual points stashed in `raw`.
function parseEonetEvents(raw, { cap = 200 } = {}) {
  const events = raw && raw.events ? raw.events : [];
  const byYear = new Map();
  for (const ev of events) {
    const geom = Array.isArray(ev.geometry) ? ev.geometry[0] : null;
    if (!geom || !Array.isArray(geom.coordinates)) continue;
    const [lng, lat] = geom.coordinates;
    if (typeof lat !== "number" || typeof lng !== "number") continue;
    const year = new Date(geom.date).getUTCFullYear();
    if (!year || isNaN(year)) continue;
    if (!byYear.has(year)) byYear.set(year, { count: 0, points: [] });
    const bucket = byYear.get(year);
    bucket.count++;
    if (bucket.points.length < cap) {
      bucket.points.push({
        title: ev.title,
        category: ev.categories && ev.categories[0] ? ev.categories[0].title : "Event",
        lat,
        lng,
        date: geom.date,
      });
    }
  }
  return Array.from(byYear.entries()).map(([year, b]) => ({
    iso_code: "GLOBAL",
    name: "Global",
    lat: null,
    lon: null,
    year,
    value: b.count,
    raw: b.points,
  }));
}

// NASA GISTEMP global temperature anomaly -> one World row per year.
function parseGistemp(raw) {
  if (typeof raw !== "string") return [];
  const lines = raw.split(/\r?\n/);
  // The CSV has a preamble line; the header is the one starting with "Year,".
  let hi = lines.findIndex((l) => l.trim().startsWith("Year,"));
  if (hi < 0) return [];
  const header = lines[hi].split(",").map((h) => h.trim());
  const iAnnual = header.indexOf("J-D"); // annual mean column
  if (iAnnual < 0) return [];
  const rows = [];
  for (let i = hi + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (line.trim().startsWith("*")) continue;
    const f = line.split(",");
    const year = parseInt(f[0], 10);
    const val = parseFloat(f[iAnnual]);
    if (isNaN(year) || year < 1880) continue;
    if (isNaN(val) || val < -5 || val > 5) continue; // sanity bound
    rows.push({
      iso_code: "WLD",
      name: "World",
      lat: null,
      lon: null,
      year,
      value: Math.round(val * 100) / 100,
    });
  }
  return rows;
}

// ------------------------------------------------------------
// SOURCES: array of endpoints. Extend freely.
// ------------------------------------------------------------
const OWID_CO2 = "https://raw.githubusercontent.com/owid/co2-data/master/owid-co2-data.csv";
const OWID_ENERGY = "https://raw.githubusercontent.com/owid/energy-data/master/owid-energy-data.csv";

const SOURCES = [
  {
    slug: "co2_emissions",
    url: OWID_CO2,
    parseData: (raw) => parseOwidColumn(raw, "co2_per_capita", { minYear: 2015 }),
  },
  {
    slug: "methane_emissions",
    url: OWID_CO2,
    parseData: (raw) => parseOwidColumn(raw, "methane", { minYear: 2015 }),
  },
  {
    slug: "ghg_emissions",
    url: OWID_CO2,
    parseData: (raw) => parseOwidColumn(raw, ["total_ghg", "total_ghg_excluding_lucf"], { minYear: 2015 }),
  },
  {
    slug: "renewable_share",
    url: OWID_ENERGY,
    parseData: (raw) => parseOwidColumn(raw, "renewables_share_elec", { minYear: 2015 }),
  },
  {
    slug: "temperature_anomaly",
    url: "https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv",
    parseData: (raw) => parseGistemp(raw),
  },
  {
    slug: "active_fires",
    url: "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&category=wildfires",
    parseData: (raw) => parseEonetEvents(raw, { cap: 200 }),
  },
  {
    slug: "natural_disasters",
    url: "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&category=severeStorms,volcanoes,drought,seaLakeIce",
    parseData: (raw) => parseEonetEvents(raw, { cap: 200 }),
  },
  {
    slug: "nasa_climate_events",
    url: "https://eonet.gsfc.nasa.gov/api/v3/events?category=wildfires,severeStorms,seaLakeIce,drought,volcanoes",
    parseData: (raw) => parseEonetEvents(raw, { cap: 60 }),
  },
  {
    slug: "eea_air_quality",
    url: "",
    async parseData() {
      let centroids, names, numericToA3;
      try {
        ({ centroids, names, numericToA3 } = require("../lib/centroids.json"));
      } catch (e) {
        console.error("  ✗ eea: could not load lib/centroids.json");
        return [];
      }
      const entries = Object.entries(centroids);
      if (!entries.length) return [];
      const lats = entries.map((e) => e[1][0]).join(",");
      const lngs = entries.map((e) => e[1][1]).join(",");
      const url =
        "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=" +
        lats +
        "&longitude=" +
        lngs +
        "&current=european_aqi";
      const res = await fetch(url);
      if (!res.ok) {
        console.error("  ✗ eea: Open-Meteo HTTP " + res.status);
        return [];
      }
      const j = await res.json();
      const arr = Array.isArray(j) ? j : [j];
      const year = new Date().getUTCFullYear();
      const rows = [];
      for (let i = 0; i < entries.length; i++) {
        const [numId, [lat, lng]] = entries[i];
        const r = arr[i];
        const aqi = r && r.current ? r.current.european_aqi : null;
        if (aqi == null) continue;
        const iso = numericToA3[numId];
        if (!iso) continue;
        rows.push({
          iso_code: iso,
          name: names[iso] || iso,
          lat,
          lon: lng,
          year,
          value: Math.round(aqi * 10) / 10,
          raw: { lat, lng },
        });
      }
      return rows;
    },
  },
  // ---- Curated reference datasets (bundled, no external API) ----
  { slug: "forest_area", url: "", parseData: () => parseCuratedCsv("forest_area.csv") },
  { slug: "global_reforestation", url: "", parseData: () => parseCuratedCsv("global_reforestation.csv") },
  { slug: "population_density", url: "", parseData: () => parseCuratedCsv("population_density.csv") },
  { slug: "heat_mortality", url: "", parseData: () => parseCuratedCsv("heat_mortality.csv") },
  { slug: "air_pollution_deaths", url: "", parseData: () => parseCuratedCsv("air_pollution_deaths.csv") },
  { slug: "malaria_dengue", url: "", parseData: () => parseCuratedCsv("malaria_dengue.csv") },
  { slug: "sea_level_rise", url: "", parseData: () => parseCuratedCsv("sea_level_rise.csv") },
  { slug: "arctic_sea_ice", url: "", parseData: () => parseCuratedCsv("arctic_sea_ice.csv") },
  { slug: "glacier_mass", url: "", parseData: () => parseCuratedCsv("glacier_mass.csv") },
];

// ------------------------------------------------------------
// DB helpers
// ------------------------------------------------------------
async function upsertLocation(row) {
  const existing = await pool.query("SELECT id FROM locations WHERE iso_code = $1 ORDER BY id LIMIT 1", [row.iso_code]);
  if (existing.rows.length) {
    await pool.query(
      `UPDATE locations SET name = $2, lat = COALESCE($3, locations.lat), lon = COALESCE($4, locations.lon)
       WHERE id = $1`,
      [existing.rows[0].id, row.name, row.lat, row.lon]
    );
    return existing.rows[0].id;
  }
  const res = await pool.query(
    `INSERT INTO locations (iso_code, name, lat, lon)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [row.iso_code, row.name, row.lat, row.lon]
  );
  return res.rows[0].id;
}

async function insertMetric(locationId, slug, year, value, raw) {
  await pool.query(
    `INSERT INTO environmental_metrics (location_id, metric_slug, year, value, raw)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (location_id, metric_slug, year) DO UPDATE
       SET value = EXCLUDED.value, raw = EXCLUDED.raw`,
    [locationId, slug, year, value, raw === undefined || raw === null ? null : JSON.stringify(raw)]
  );
}

// ------------------------------------------------------------
// Per-source ingestion
// ------------------------------------------------------------
async function ingestSource(source) {
  console.log(`→ Fetching ${source.slug} ...`);
  let raw;
  if (source.url) {
    raw = await getRaw(source.url);
  }
  const rows = await source.parseData(raw);

  let written = 0;
  for (const row of rows) {
    const locationId = await upsertLocation(row);
    await insertMetric(locationId, source.slug, row.year, row.value, row.raw);
    written++;
  }
  console.log(`  ✓ ${source.slug}: ${written} rows written`);
}

// ------------------------------------------------------------
// Main
// ------------------------------------------------------------
async function main() {
  const only = (process.env.INGEST_SOURCES || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const targets = only.length ? SOURCES.filter((s) => only.includes(s.slug)) : SOURCES;

  for (const source of targets) {
    try {
      await ingestSource(source);
    } catch (err) {
      console.error(`  ✗ ${source.slug} failed: ${err.message}`);
    }
  }
}

main()
  .then(() => {
    console.log("Ingestion complete.");
    return pool.end();
  })
  .catch(async (err) => {
    console.error("Fatal error:", err);
    await pool.end();
    process.exit(1);
  });
