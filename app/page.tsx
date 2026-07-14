// app/page.tsx
// Server component: loads the distinct metric slugs that power the sidebar
// filter, then renders the interactive client dashboard.
import EcoDashboard from "@/components/EcoDashboard";
import { pool } from "@/utils/db";
import { METRICS_BY_SLUG } from "@/lib/metrics";

export const dynamic = "force-dynamic";

async function getMetricSlugs(): Promise<string[]> {
  let fromDb: string[] = [];
  try {
    const res = await pool.query("SELECT metric_slug FROM metric_slugs");
    fromDb = (res.rows as any[]).map((r) => r.metric_slug);
  } catch (err) {
    console.error("Could not load metric slugs:", err);
  }
  // Simulation metrics and derived indexes (e.g. the CVI) carry no data rows,
  // so they never appear in the view — pull their slugs straight from the
  // registry so the sidebar can always show them.
  const simSlugs = Object.values(METRICS_BY_SLUG)
    .filter((m) => m.kind === "simulation" || m.source === "derived")
    .map((m) => m.slug);
  return Array.from(new Set([...fromDb, ...simSlugs]));
}

export default async function Page() {
  const slugs = await getMetricSlugs();

  return (
    <main className="w-full max-w-[1800px] px-4 py-8 xl:mx-auto">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-eco-accent">
          EcoPulse
        </h1>
        <p className="text-eco-muted">
          The Planetary Health &amp; Climate Vulnerability Index
        </p>
      </header>
      <EcoDashboard slugs={slugs} />
    </main>
  );
}
