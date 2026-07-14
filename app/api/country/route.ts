// app/api/country/route.ts
// Returns a cross-metric profile for a single country (identified by its
// numeric world-atlas id / iso_code), powering the "Explore Country" panel.
import { NextRequest, NextResponse } from "next/server";
import { computeCountryProfile } from "@/lib/cvi";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const iso = req.nextUrl.searchParams.get("iso");
  if (!iso) {
    return NextResponse.json({ error: "iso is required" }, { status: 400 });
  }
  try {
    const profile = await computeCountryProfile(iso);
    return NextResponse.json(profile);
  } catch (err) {
    console.error("API /country error:", err);
    return NextResponse.json({ error: "country lookup failed" }, { status: 500 });
  }
}
