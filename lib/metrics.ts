// lib/metrics.ts
// ============================================================
// Central registry of every dataset the EcoPulse dashboard can render.
// The dashboard is registry-driven: labels, units, color direction and the
// render mode (kind) all come from here, so adding a dataset is a two-step
// change — register it here and add a matching ingestion source in
// scripts/ingest.js.
// ============================================================

export type MetricKind = "choropleth" | "points" | "timeseries" | "simulation";
export type MetricSource = "live" | "curated" | "simulation" | "derived";

export interface MetricDef {
  slug: string;
  label: string;
  unit: string;
  kind: MetricKind;
  group: string;
  source: MetricSource;
  /** When true, a HIGHER value is better (greener on the map). */
  invert?: boolean;
  description?: string;
  /** Non-DB metrics (e.g. derived indexes) are served by a custom endpoint. */
  endpoint?: string;
}

export const METRICS: MetricDef[] = [
  // ---- Emissions ----
  {
    slug: "co2_emissions",
    label: "CO₂ per capita",
    unit: "t CO₂/cap",
    kind: "choropleth",
    group: "Emissions",
    source: "live",
    description:
      "Carbon dioxide emissions per person, measured in metric tonnes. Source: Our World in Data (latest available year per country).",
  },
  {
    slug: "methane_emissions",
    label: "Methane emissions",
    unit: "Mt CH₄",
    kind: "choropleth",
    group: "Emissions",
    source: "live",
    description:
      "Total methane emissions in million tonnes. A potent short-lived greenhouse gas. Source: Our World in Data.",
  },
  {
    slug: "ghg_emissions",
    label: "Greenhouse gases",
    unit: "Mt CO₂e",
    kind: "choropleth",
    group: "Emissions",
    source: "live",
    description:
      "Total greenhouse-gas emissions including all Kyoto gases, in million tonnes of CO₂-equivalent. Source: Our World in Data.",
  },

  // ---- Climate & Cryosphere ----
  {
    slug: "temperature_anomaly",
    label: "Temperature anomaly",
    unit: "°C vs 1951–80",
    kind: "timeseries",
    group: "Climate & Cryosphere",
    source: "live",
    description:
      "Global mean surface temperature anomaly relative to the 1951–1980 average. Source: NASA GISTEMP.",
  },
  {
    slug: "sea_level_rise",
    label: "Sea level rise",
    unit: "mm",
    kind: "timeseries",
    group: "Climate & Cryosphere",
    source: "curated",
    description:
      "Global mean sea level (satellite era) relative to the 1993–2008 mean. Reference values from NOAA/NASA altimetry.",
  },
  {
    slug: "arctic_sea_ice",
    label: "Arctic sea ice (Sept)",
    unit: "M km²",
    kind: "timeseries",
    group: "Climate & Cryosphere",
    source: "curated",
    description:
      "September minimum extent of Arctic sea ice. Reference values from NSIDC.",
  },
  {
    slug: "glacier_mass",
    label: "Glacier mass balance",
    unit: "Gt",
    kind: "timeseries",
    group: "Climate & Cryosphere",
    source: "curated",
    invert: true,
    description:
      "Cumulative mass balance of reference glaciers (negative = net loss). Source: WGMS.",
  },

  // ---- Energy & Land ----
  {
    slug: "renewable_share",
    label: "Renewable electricity",
    unit: "% of electricity",
    kind: "choropleth",
    group: "Energy & Land",
    source: "live",
    invert: true,
    description:
      "Share of electricity generated from renewable sources. Source: Our World in Data (Energy).",
  },
  {
    slug: "forest_area",
    label: "Forest cover",
    unit: "% of land",
    kind: "choropleth",
    group: "Energy & Land",
    source: "curated",
    invert: true,
    description:
      "Forest area as a share of total land area. Reference values (FAO Global Forest Resources Assessment).",
  },
  {
    slug: "global_reforestation",
    label: "Net forest change",
    unit: "M ha/yr",
    kind: "choropleth",
    group: "Energy & Land",
    source: "curated",
    invert: true,
    description:
      "Annual net forest-area change — positive values indicate reforestation / afforestation. Reference estimates (FAO).",
  },
  {
    slug: "population_density",
    label: "Population density",
    unit: "people/km²",
    kind: "choropleth",
    group: "Energy & Land",
    source: "curated",
    description:
      "Population per square kilometre of land area. Reference values (World Bank / UN).",
  },

  // ---- Health ----
  {
    slug: "heat_mortality",
    label: "Heat mortality",
    unit: "deaths / 100k",
    kind: "choropleth",
    group: "Health",
    source: "curated",
    description:
      "Mortality attributable to high temperatures, per 100,000 people. Reference estimates (IHME GBD).",
  },
  {
    slug: "air_pollution_deaths",
    label: "Air-pollution deaths",
    unit: "deaths / 100k",
    kind: "choropleth",
    group: "Health",
    source: "curated",
    description:
      "Mortality from ambient particulate (PM2.5) air pollution, per 100,000 people. Reference estimates (IHME GBD).",
  },
  {
    slug: "malaria_dengue",
    label: "Vector-borne cases",
    unit: "cases / 100k",
    kind: "choropleth",
    group: "Health",
    source: "curated",
    description:
      "Combined malaria + dengue incidence per 100,000 people. Reference estimates (WHO).",
  },

  // ---- Air Quality ----
  {
    slug: "eea_air_quality",
    label: "European Air Quality",
    unit: "EAQI",
    kind: "choropleth",
    group: "Air Quality",
    source: "live",
    description:
      "European Air Quality Index (higher = worse). Source: Open-Meteo / Copernicus.",
  },

  // ---- Events ----
  {
    slug: "active_fires",
    label: "Active fires",
    unit: "events",
    kind: "points",
    group: "Events",
    source: "live",
    description:
      "Currently active wildfire detections from NASA EONET. Drag the globe; markers are plotted by year.",
  },
  {
    slug: "natural_disasters",
    label: "Natural disasters",
    unit: "events",
    kind: "points",
    group: "Events",
    source: "live",
    description:
      "Recent storms, volcanoes, droughts and ice events from NASA EONET.",
  },
  {
    slug: "nasa_climate_events",
    label: "NASA climate events",
    unit: "events",
    kind: "points",
    group: "Events",
    source: "live",
    description:
      "Archived NASA EONET climate events (wildfires, storms, ice, drought, volcanoes).",
  },

  // ---- Derived index ----
  {
    slug: "cvi",
    label: "Climate Vulnerability Index",
    unit: "CVI (0–100)",
    kind: "choropleth",
    group: "Index",
    source: "derived",
    endpoint: "/api/cvi",
    description:
      "Composite of heat mortality, air-pollution deaths, malaria/dengue burden, sea-level rise and CO₂ emissions (each worse) with renewable-energy share (better). Each is min–max normalised across reporting countries and averaged to a 0–100 score — higher means more vulnerable.",
  },

  // ---- Simulations ----
  {
    slug: "sim_wildfire",
    label: "Wildfire Propagation",
    unit: "simulation",
    kind: "simulation",
    group: "Simulations",
    source: "simulation",
    description:
      "Interactive cellular-automaton wildfire: ignite the landscape and watch spread driven by wind and fuel load.",
  },
  {
    slug: "sim_routing",
    label: "Resource Routing",
    unit: "simulation",
    kind: "simulation",
    group: "Simulations",
    source: "simulation",
    description:
      "Interactive shortest-path routing across terrain: place a depot and a demand hub and compute the optimal supply route.",
  },
];

export const METRICS_BY_SLUG: Record<string, MetricDef> = Object.fromEntries(
  METRICS.map((m) => [m.slug, m])
);

export const SIMULATION_SLUGS = METRICS.filter(
  (m) => m.kind === "simulation"
).map((m) => m.slug);
