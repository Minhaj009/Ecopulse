// app/api/cvi/route.ts
// Computes the Climate Vulnerability Index for every country and returns it
// in the same mapData shape as /api/metrics so the dashboard can render it as
// a choropleth directly.
import { NextRequest, NextResponse } from "next/server";
import { computeCvi } from "@/lib/cvi";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest) {
  try {
    const mapData = await computeCvi();
    return NextResponse.json({ slug: "cvi", mapData, seriesData: [] });
  } catch (err) {
    console.error("API /cvi error:", err);
    return NextResponse.json({ error: "cvi calculation failed" }, { status: 500 });
  }
}
