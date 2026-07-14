// app/api/metrics/route.ts
// Returns aggregated data for a given metric_slug:
//   - mapData: every (location, year) value — joined to geo via `iso_code`
//     (the numeric world-atlas id stored as a string). The dashboard picks
//     the latest year (or a selected year) per location for the choropleth.
//   - seriesData: global yearly average (for the line chart)
import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/utils/db";
import { getNumericId } from "@/lib/iso";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug");
  if (!slug) {
    return NextResponse.json({ error: "slug is required" }, { status: 400 });
  }

  // Lightweight mode: distinct years only (used to build the global year list).
  if (req.nextUrl.searchParams.get("years") === "1") {
    const yRes = await pool.query(
      `SELECT DISTINCT year FROM environmental_metrics WHERE metric_slug = $1 ORDER BY year`,
      [slug]
    );
    return NextResponse.json({
      slug,
      years: (yRes.rows as any[]).map((r) => Number(r.year)),
    });
  }

  try {
    const mapRes = await pool.query(
      `SELECT l.iso_code, l.name, l.lat, l.lon, m.value, m.year, m.raw
       FROM environmental_metrics m
       JOIN locations l ON l.id = m.location_id
       WHERE m.metric_slug = $1
       ORDER BY m.year`,
      [slug]
    );

    // Return every yearly value; the client selects the year to display.
const mapData = (mapRes.rows as any[]).map((r) => ({
  iso_code: r.iso_code,
  id: getNumericId(r.iso_code) ?? null,
  name: r.name,
  value: Number(r.value),
  year: Number(r.year),
  lat: r.lat,
  lon: r.lon,
  raw: r.raw ?? null,
}));

    const seriesRes = await pool.query(
      `SELECT year, AVG(value) AS value
       FROM environmental_metrics
       WHERE metric_slug = $1
       GROUP BY year
       ORDER BY year`,
      [slug]
    );
    const seriesData = (seriesRes.rows as any[]).map((r) => ({
      year: Number(r.year),
      value: Number(r.value),
    }));

    return NextResponse.json({ slug, mapData, seriesData });
  } catch (err) {
    console.error("API /metrics error:", err);
    return NextResponse.json({ error: "query failed" }, { status: 500 });
  }
}
