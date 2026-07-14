// lib/cvi.ts
// ============================================================
// Climate Vulnerability Index (CVI) — a derived metric.
// Six component datasets are min–max normalised across the countries that
// report them; for "lower-is-better" components the score is inverted so that
// a higher renewable share lowers exposure. The per-country exposures are
// averaged to a 0–100 score (higher = more vulnerable).
// ============================================================
import { pool } from "@/utils/db";
import { getNumericId } from "@/lib/iso";
import { METRICS_BY_SLUG } from "@/lib/metrics";

export interface CviComponent {
  slug: string;
  /** "higher" => a larger value is worse; "lower" => larger is better. */
  dir: "higher" | "lower";
}

export const CVI_COMPONENTS: CviComponent[] = [
  { slug: "heat_mortality", dir: "higher" },
  { slug: "air_pollution_deaths", dir: "higher" },
  { slug: "malaria_dengue", dir: "higher" },
  { slug: "sea_level_rise", dir: "higher" },
  { slug: "co2_emissions", dir: "higher" },
  { slug: "renewable_share", dir: "lower" },
];

export interface CviLatestRow {
  iso_code: string;
  name: string;
  metric_slug: string;
  value: number;
  year: number;
}

// Latest value per (metric_slug, location) for the requested slugs.
async function fetchLatest(slugs: string[]): Promise<CviLatestRow[]> {
  if (slugs.length === 0) return [];
  const res = await pool.query(
    `SELECT m.metric_slug, l.iso_code, l.name, m.value, m.year
     FROM environmental_metrics m
     JOIN locations l ON l.id = m.location_id
     WHERE m.metric_slug = ANY($1)
       AND m.year = (SELECT MAX(year) FROM environmental_metrics m2
                     WHERE m2.metric_slug = m.metric_slug
                       AND m2.location_id = m.location_id)`,
    [slugs]
  );
  return (res.rows as any[]).map((r) => ({
    iso_code: r.iso_code,
    name: r.name,
    metric_slug: r.metric_slug,
    value: Number(r.value),
    year: Number(r.year),
  }));
}

export interface CviCountry {
  id: number | null;
  iso_code: string;
  name: string;
  value: number;
  year: number;
}

export async function computeCvi(): Promise<CviCountry[]> {
  const rows = await fetchLatest(CVI_COMPONENTS.map((c) => c.slug));

  const byCountry = new Map<
    string,
    { iso: string; name: string; vals: Record<string, number>; year: number }
  >();
  for (const r of rows) {
    const e =
      byCountry.get(r.iso_code) ??
      { iso: r.iso_code, name: r.name, vals: {}, year: 0 };
    e.vals[r.metric_slug] = r.value;
    e.year = Math.max(e.year, r.year);
    byCountry.set(r.iso_code, e);
  }

  const range = new Map<string, { min: number; max: number }>();
  for (const c of CVI_COMPONENTS) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const e of byCountry.values()) {
      const v = e.vals[c.slug];
      if (typeof v === "number" && isFinite(v)) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    if (isFinite(lo)) range.set(c.slug, { min: lo, max: hi });
  }

  const out: CviCountry[] = [];
  for (const [iso, e] of byCountry) {
    let sum = 0;
    let n = 0;
    for (const c of CVI_COMPONENTS) {
      const v = e.vals[c.slug];
      const rng = range.get(c.slug);
      if (
        typeof v === "number" &&
        isFinite(v) &&
        rng &&
        rng.max > rng.min
      ) {
        let norm = (v - rng.min) / (rng.max - rng.min);
        if (c.dir === "lower") norm = 1 - norm;
        sum += norm;
        n++;
      }
    }
    if (n > 0) {
      out.push({
        id: getNumericId(iso) ?? null,
        iso_code: iso,
        name: e.name,
        value: Math.round((sum / n) * 1000) / 10,
        year: e.year,
      });
    }
  }
  return out;
}

export interface CountryMetric {
  slug: string;
  label: string;
  unit: string;
  value: number;
  year: number;
}

export interface CountryProfile {
  iso_code: string;
  name: string | null;
  cvi: number | null;
  cviYear: number | null;
  metrics: CountryMetric[];
}

export async function computeCountryProfile(
  iso: string
): Promise<CountryProfile> {
  const rows = await fetchLatest(CVI_COMPONENTS.map((c) => c.slug));
  const mine = rows.filter((r) => r.iso_code === iso);

  const vals: Record<string, { value: number; year: number }> = {};
  let name: string | null = null;
  for (const r of mine) {
    vals[r.metric_slug] = { value: r.value, year: r.year };
    name = r.name ?? name;
  }

  const all = await computeCvi();
  const me = all.find((c) => c.iso_code === iso) ?? null;

  const metrics: CountryMetric[] = CVI_COMPONENTS.map((c) => {
    const v = vals[c.slug];
    const def = METRICS_BY_SLUG[c.slug];
    return {
      slug: c.slug,
      label: def?.label ?? c.slug,
      unit: def?.unit ?? "",
      value: v ? v.value : NaN,
      year: v ? v.year : 0,
    };
  }).filter((m) => isFinite(m.value));

  return {
    iso_code: iso,
    name,
    cvi: me ? me.value : null,
    cviYear: me ? me.year : null,
    metrics,
  };
}
