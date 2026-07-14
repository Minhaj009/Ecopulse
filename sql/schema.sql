-- ============================================================
-- EcoPulse: The Planetary Health & Climate Vulnerability Index
-- Flexible, slug-based schema for arbitrary environmental metrics.
-- ============================================================

-- Locations: one row per geographic entity (country / region / point).
CREATE TABLE IF NOT EXISTS locations (
    id          SERIAL PRIMARY KEY,
    iso_code    TEXT,
    name        TEXT NOT NULL,
    lat         DOUBLE PRECISION,
    lon         DOUBLE PRECISION,
    UNIQUE (iso_code, name)
);

-- Environmental metrics: a single generic fact table keyed by slug + year.
-- Adding a new data source never requires a schema migration — just a new
-- metric_slug value inserted by scripts/ingest.js.
CREATE TABLE IF NOT EXISTS environmental_metrics (
    id          BIGSERIAL PRIMARY KEY,
    location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    metric_slug TEXT NOT NULL,
    year        INTEGER NOT NULL,
    value       DOUBLE PRECISION,
    raw         JSONB,
    UNIQUE (location_id, metric_slug, year)
);

CREATE INDEX IF NOT EXISTS idx_metrics_slug_year ON environmental_metrics (metric_slug, year);

-- Convenience view: distinct slugs that power the sidebar filter.
CREATE OR REPLACE VIEW metric_slugs AS
SELECT DISTINCT metric_slug
FROM environmental_metrics
ORDER BY metric_slug;
