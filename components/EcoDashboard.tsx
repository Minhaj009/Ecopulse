"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ComposableMap,
  Geographies,
  Geography,
  Graticule,
  Marker,
  Sphere,
} from "react-simple-maps";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { METRICS_BY_SLUG, type MetricKind } from "@/lib/metrics";
import type { CountryProfile } from "@/lib/cvi";
import WildfireSimulation from "@/components/WildfireSimulation";
import ResourceRouting from "@/components/ResourceRouting";

const GEO_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json";

const labelOf = (s: string) => METRICS_BY_SLUG[s]?.label ?? s;
const unitOf = (s: string) => METRICS_BY_SLUG[s]?.unit ?? "";
const kindOf = (s: string): MetricKind | undefined => METRICS_BY_SLUG[s]?.kind;

interface MapDatum {
  iso_code: string;
  id: number | null;
  name: string;
  value: number;
  year: number;
  lat: number | null;
  lon: number | null;
  raw: any;
}
interface SeriesPoint {
  year: number;
  value: number | null;
}
interface MetricResponse {
  slug: string;
  mapData: MapDatum[];
  seriesData: SeriesPoint[];
}

// ---- color scale (blue -> yellow -> red) ----
const STOPS: Array<[number, [number, number, number]]> = [
  [0, [34, 94, 168]],
  [0.5, [250, 204, 21]],
  [1, [220, 38, 38]],
];
function lerp(a: number, b: number, t: number) {
  return Math.round(a + (b - a) * t);
}
function colorFor(v: number, min: number, max: number): string {
  if (!isFinite(min) || !isFinite(max) || min === max) return "#2b3a55";
  const t = Math.min(1, Math.max(0, (v - min) / (max - min)));
  let lo = STOPS[0];
  let hi = STOPS[STOPS.length - 1];
  for (let i = 0; i < STOPS.length - 1; i++) {
    if (t >= STOPS[i][0] && t <= STOPS[i + 1][0]) {
      lo = STOPS[i];
      hi = STOPS[i + 1];
      break;
    }
  }
  const span = hi[0] - lo[0] || 1;
  const k = (t - lo[0]) / span;
  const r = lerp(lo[1][0], hi[1][0], k);
  const g = lerp(lo[1][1], hi[1][1], k);
  const b = lerp(lo[1][2], hi[1][2], k);
  return `rgb(${r}, ${g}, ${b})`;
}

interface TooltipState {
  x: number;
  y: number;
  title: string;
  lines: string[];
}

// Great-circle half-sphere test: is [lng,lat] on the near side of the globe?
// geoOrthographic centers on [-rotate[0], -rotate[1]]; points within 90° are visible.
function isFrontFacing(lat: number, lng: number, rot: [number, number, number]): boolean {
  const phi1 = (lat * Math.PI) / 180;
  const phi2 = (-rot[1] * Math.PI) / 180;
  const dLam = (-rot[0] - lng) * (Math.PI / 180);
  const d = Math.acos(
    Math.sin(phi1) * Math.sin(phi2) + Math.cos(phi1) * Math.cos(phi2) * Math.cos(dLam)
  );
  return d <= Math.PI / 2 + 0.04;
}

// Normalize a world-atlas geometry id (sometimes zero-padded, e.g. "050") into
// the plain numeric string we key our data by ("50").
function geoKey(id: string | number | undefined): string | null {
  if (id === undefined || id === null || id === "") return null;
  const n = Number(id);
  return isFinite(n) ? String(n) : String(id);
}

export default function EcoDashboard({ slugs }: { slugs: string[] }) {
  const [slug, setSlug] = useState(slugs[0] ?? "");
  const [year, setYear] = useState<number | "latest">("latest");
  const [data, setData] = useState<MetricResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [rotation, setRotation] = useState<[number, number, number]>([0, 0, 0]);
  const [scale, setScale] = useState(170);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [profile, setProfile] = useState<CountryProfile | null>(null);

  const dragging = useRef(false);
  const lastPos = useRef<[number, number]>([0, 0]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    setSelected(null);
    const endpoint = METRICS_BY_SLUG[slug]?.endpoint ?? "/api/metrics";
    fetch(`${endpoint}?slug=${encodeURIComponent(slug)}`)
      .then((r) => r.json())
      .then((json: MetricResponse) => {
        setData(json);
        setYear("latest");
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [slug]);

  const kind = kindOf(slug);
  const isChoropleth = kind === "choropleth";
  const isPoints = kind === "points";
  const isTimeseries = kind === "timeseries";
  const isSimulation = kind === "simulation";

  // all rows grouped by numeric id (matches world-atlas geo.id)
  const allById = useMemo(() => {
    const m = new Map<string, MapDatum[]>();
    for (const d of data?.mapData ?? []) {
      const key = d.id != null ? String(d.id) : "__global__";
      const arr = m.get(key) ?? [];
      arr.push(d);
      m.set(key, arr);
    }
    return m;
  }, [data]);

  // pick the chosen (or latest) year per location.
  // If a specific year has no data for a location, it is omitted (blank globe).
  const current = useMemo(() => {
    const m = new Map<string, MapDatum>();
    for (const [key, arr] of allById) {
      if (year === "latest") {
        let chosen = arr[0];
        for (const d of arr) if (d.year > chosen.year) chosen = d;
        m.set(key, chosen);
      } else {
        const found = arr.find((d) => d.year === year);
        if (found) m.set(key, found);
      }
    }
    return m;
  }, [allById, year]);

  // WP2: when a country is selected on a choropleth map, load its cross-metric
  // profile (incl. the Climate Vulnerability Index) from /api/country.
  useEffect(() => {
    if (!isChoropleth || !selected) {
      setProfile(null);
      return;
    }
    // `selected` is the numeric world-atlas geometry id, but /api/country (and
    // computeCountryProfile) key the profile on the ISO code, so resolve it
    // from the matched map datum before requesting.
    const iso = current.get(selected)?.iso_code ?? selected;
    let cancelled = false;
    setProfile(null);
    fetch(`/api/country?iso=${encodeURIComponent(iso)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((json: CountryProfile) => {
        if (!cancelled) setProfile(json);
      })
      .catch(() => {
        if (!cancelled) setProfile(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isChoropleth, selected, slug, current]);

  const { min, max } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const d of current.values()) {
      if (isFinite(d.value)) {
        lo = Math.min(lo, d.value);
        hi = Math.max(hi, d.value);
      }
    }
    if (!isFinite(lo)) {
      lo = 0;
      hi = 0;
    }
    return { min: lo, max: hi };
  }, [current]);

  const ranking = useMemo(() => {
    return Array.from(current.values())
      .filter((d) => isFinite(d.value) && d.id != null)
      .sort((a, b) => b.value - a.value)
      .slice(0, 15);
  }, [current]);

  // Years that actually have data for THIS metric — keeps the selector clean.
  const years = useMemo(() => {
    const s = new Set<number>();
    for (const d of data?.mapData ?? []) s.add(d.year);
    return Array.from(s).sort((a, b) => a - b);
  }, [data]);

  // WP3: auto-step the year forward across the available years (loops).
  useEffect(() => {
    if (!playing) return;
    if (years.length < 2) {
      setPlaying(false);
      return;
    }
    const id = setInterval(() => {
      setYear((prev) => {
        const cur = prev === "latest" ? years[years.length - 1] : (prev as number);
        const idx = years.indexOf(cur);
        const nextIdx = idx + 1 < years.length ? idx + 1 : 0;
        return years[nextIdx];
      });
    }, 750);
    return () => clearInterval(id);
  }, [playing, years]);

  // Point datasets (fires, disasters, events) carry an array of geo-located
  // occurrences in `raw` for the selected year.
  const pointRow = useMemo(() => {
    if (!isPoints) return null;
    return current.get("__global__") ?? null;
  }, [isPoints, current]);
  const events: any[] = Array.isArray(pointRow?.raw)
    ? pointRow.raw
    : pointRow?.raw?.events ?? [];

  // Global time-series (e.g. Arctic sea ice, glacier mass) have a single
  // world-level value per year — show it as a readout on the globe, and color
  // the entire globe by where the current year sits in the historical range.
  const globalRow = useMemo(() => {
    if (!isTimeseries) return null;
    return current.get("__global__") ?? null;
  }, [isTimeseries, current]);

  const globalColor = useMemo(() => {
    if (!isTimeseries || !globalRow) return null;
    const vals = (data?.seriesData ?? [])
      .map((p) => p.value)
      .filter((v): v is number => typeof v === "number" && isFinite(v));
    if (vals.length === 0) return null;
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    return colorFor(globalRow.value, lo, hi);
  }, [isTimeseries, globalRow, data]);

  // wheel zoom that does NOT scroll the page (non-passive native listener)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setScale((s) => Math.max(80, Math.min(420, s * (e.deltaY < 0 ? 1.1 : 0.9))));
    };
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  }, []);

  function onDown(e: React.MouseEvent) {
    dragging.current = true;
    lastPos.current = [e.clientX, e.clientY];
  }
  function onMove(e: React.MouseEvent) {
    if (!dragging.current) return;
    const [lx, ly] = lastPos.current;
    const dx = e.clientX - lx;
    const dy = e.clientY - ly;
    lastPos.current = [e.clientX, e.clientY];
    setRotation((r) => [
      r[0] + dx * 0.4,
      Math.max(-90, Math.min(90, r[1] - dy * 0.4)),
      0,
    ]);
  }
  function onUp() {
    dragging.current = false;
  }

  const selectedDatum = selected ? current.get(selected) ?? null : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)_340px]">
      {/* ---- sidebar (dataset nav) ---- */}
      <aside className="flex flex-col gap-4">
        <div className="rounded-lg border border-eco-border bg-eco-card p-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-eco-muted">
            Datasets
          </div>
          <nav className="flex flex-col gap-1">
            {slugs.map((s) => (
              <button
                key={s}
                onClick={() => setSlug(s)}
                className={`rounded-md px-3 py-1.5 text-left text-sm font-medium transition ${
                  s === slug
                    ? "bg-eco-accent text-eco-dark"
                    : "text-eco-muted hover:bg-eco-dark/60 hover:text-eco-text"
                }`}
              >
                {labelOf(s)}
              </button>
            ))}
          </nav>
        </div>

        {years.length > 0 && (
          <>
          <select
            value={year === "latest" ? "latest" : String(year)}
            onChange={(e) =>
              setYear(e.target.value === "latest" ? "latest" : Number(e.target.value))
            }
            className="rounded-md border border-eco-border bg-eco-card px-2 py-1.5 text-sm text-eco-text"
          >
            <option value="latest">Latest ({years[years.length - 1]})</option>
            {years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
          {!isSimulation && (
            <button
              onClick={() => setPlaying((p) => !p)}
              className={`rounded-md border border-eco-border px-2 py-1.5 text-sm font-medium transition ${
                playing
                  ? "bg-eco-accent text-eco-dark"
                  : "text-eco-muted hover:bg-eco-dark/60 hover:text-eco-text"
              }`}
            >
              {playing ? "Pause" : "Play timeline"}
            </button>
          )}
          </>
        )}
        <span className="text-sm text-eco-muted">
          {labelOf(slug)}
          {loading && " · loading…"}
          {error && " · error"}
        </span>
      </aside>

      {/* ---- map / globe (or simulation) ---- */}
      {isSimulation ? (
        <div className="relative overflow-hidden rounded-lg border border-eco-border bg-[#0b1220] p-4">
          {slug === "sim_wildfire" ? <WildfireSimulation /> : <ResourceRouting />}
        </div>
      ) : (
      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-lg border border-eco-border bg-[#0b1220]"
        style={{ cursor: dragging.current ? "grabbing" : "grab" }}
        onMouseDown={onDown}
        onMouseMove={onMove}
        onMouseUp={onUp}
        onMouseLeave={onUp}
      >
        <ComposableMap
          projection="geoOrthographic"
          projectionConfig={{ scale, rotate: rotation, center: [0, 0] }}
          width={800}
          height={800}
          style={{ width: "100%", height: "auto" }}
        >
          <Sphere id="sphere" fill="#0b1220" stroke="#1e293b" strokeWidth={0.5} />
          <Graticule stroke="#1e293b" strokeWidth={0.3} />
          <Geographies geography={GEO_URL}>
            {({ geographies }: { geographies: any[] }) =>
              geographies.map((geo) => {
                const d = current.get(geoKey(geo.id) ?? "");
                const fill =
                  d && isFinite(d.value)
                    ? colorFor(d.value, min, max)
                    : isTimeseries && globalColor
                    ? globalColor
                    : "#1f2937";
                const isSel = selected === geoKey(geo.id);
                return (
                  <Geography
                    key={geo.rsmKey}
                    geography={geo}
                    fill={fill}
                    stroke={isSel ? "#e2e8f0" : "#0b1220"}
                    strokeWidth={isSel ? 1 : 0.3}
                    style={{
                      default: { outline: "none" },
                      hover: { outline: "none", fill: isSel ? fill : "#3b82f6" },
                      pressed: { outline: "none" },
                    }}
                    onMouseMove={(e: any) => {
                      if (dragging.current) return;
                      if (isTimeseries && globalRow) {
                        setTooltip({
                          x: e.clientX,
                          y: e.clientY,
                          title: geo.properties?.name ?? "World",
                          lines: [
                            `${labelOf(slug)}: ${globalRow.value.toLocaleString()} ${
                              unitOf(slug)
                            }`,
                            `Year: ${globalRow.year}`,
                          ],
                        });
                        return;
                      }
                      setTooltip({
                        x: e.clientX,
                        y: e.clientY,
                        title: geo.properties?.name ?? "Unknown",
                        lines: d
                          ? [
                              `${labelOf(slug)}: ${d.value.toLocaleString()} ${
                                unitOf(slug)
                              }`,
                              `Year: ${d.year}`,
                            ]
                          : ["No data"],
                      });
                    }}
                    onMouseLeave={() => setTooltip(null)}
                    onClick={() => setSelected(isSel ? null : (geoKey(geo.id) ?? null))}
                  />
                );
              })
            }
          </Geographies>

          {isPoints &&
            events.map((ev: any, i: number) => {
              if (!isFrontFacing(ev.lat, ev.lng, rotation)) return null;
              return (
                <Marker key={i} coordinates={[ev.lng, ev.lat]}>
                  <g
                    onMouseMove={(e: any) =>
                      setTooltip({
                        x: e.clientX,
                        y: e.clientY,
                        title: `#${i + 1} · ${ev.title ?? "Event"}`,
                        lines: [
                          ev.category ?? "",
                          ev.date ? ev.date.slice(0, 10) : "",
                        ],
                      })
                    }
                    onMouseLeave={() => setTooltip(null)}
                    style={{ cursor: "pointer" }}
                  >
                    <circle r={9} fill="none" stroke="#34d399" strokeWidth={1.25} opacity={0.4} />
                    <circle
                      r={6}
                      fill="#34d399"
                      stroke="#0b1120"
                      strokeWidth={1.5}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      style={{
                        fontFamily: "system-ui, sans-serif",
                        fontSize: "7px",
                        fontWeight: 700,
                        fill: "#0b1120",
                        pointerEvents: "none",
                      }}
                    >
                      {i + 1}
                    </text>
                  </g>
                </Marker>
              );
            })}
        </ComposableMap>

        {/* global readout for world-level time series */}
        {globalRow && (
          <div className="pointer-events-none absolute top-3 left-3 rounded bg-black/40 px-3 py-2 text-eco-text">
            <div className="text-xs text-eco-muted">{labelOf(slug)} · {globalRow.year}</div>
            <div className="text-lg font-bold">
              {globalRow.value.toLocaleString()} {unitOf(slug)}
            </div>
          </div>
        )}

        {/* legend */}
        {isChoropleth && (
          <div className="pointer-events-none absolute bottom-3 left-3 rounded bg-black/40 px-3 py-2 text-xs text-eco-muted">
            <div className="mb-1">{unitOf(slug)}</div>
            <div className="flex items-center gap-2">
              <span>{min.toLocaleString()}</span>
              <div
                className="h-2 w-32 rounded"
                style={{
                  background:
                    "linear-gradient(to right, rgb(34,94,168), rgb(250,204,21), rgb(220,38,38))",
                }}
              />
              <span>{max.toLocaleString()}</span>
            </div>
          </div>
        )}

        {/* WP4: error / loading / empty states */}
        {error && (
          <div className="absolute top-3 right-3 rounded bg-red-900/80 px-3 py-2 text-xs text-red-100">
            Failed to load data: {error}
          </div>
        )}
        {loading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-black/30">
            <span className="animate-pulse text-sm text-eco-muted">Loading…</span>
          </div>
        )}
        {!loading && !error && !isSimulation && !isPoints && !isTimeseries && current.size === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-eco-muted">
            No data available for this metric{year !== "latest" ? ` in ${year}` : ""}.
          </div>
        )}

        <div className="pointer-events-none absolute bottom-3 right-3 rounded bg-black/40 px-2 py-1 text-[10px] text-eco-muted">
          drag to rotate · scroll to zoom
        </div>
      </div>
      )}

      {/* ---- side panel ---- */}
      <aside className="flex flex-col gap-4">
        {isChoropleth && selectedDatum && (
          <div className="rounded-lg border border-eco-border bg-eco-card p-4">
            <div className="text-eco-accent">{selectedDatum.name}</div>
            <div className="mt-1 text-2xl font-bold text-eco-text">
              {selectedDatum.value.toLocaleString()}
            </div>
            <div className="text-sm text-eco-muted">
              {unitOf(slug)} · {selectedDatum.year}
            </div>
          </div>
        )}

        {isChoropleth && profile && (
          <div className="rounded-lg border border-eco-border bg-eco-card p-4">
            <div className="text-sm font-semibold text-eco-text">
              {profile.name ?? "Country"} profile
            </div>
            {profile.cvi != null && (
              <div className="mt-1">
                <span className="text-xs text-eco-muted">Climate Vulnerability Index</span>
                <div className="text-2xl font-bold text-eco-text">
                  {profile.cvi.toFixed(1)}
                  <span className="ml-1 text-xs font-normal text-eco-muted">/100</span>
                </div>
              </div>
            )}
            <div className="mt-3 space-y-1 text-sm">
              {profile.metrics.map((m) => (
                <div key={m.slug} className="flex items-center justify-between gap-2">
                  <span className="truncate text-eco-muted">{m.label}</span>
                  <span className="font-medium text-eco-text">
                    {m.value.toLocaleString()} {m.unit}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {isChoropleth && (
          <div className="rounded-lg border border-eco-border bg-eco-card p-4">
            <div className="mb-2 text-sm font-semibold text-eco-text">
              Top {ranking.length} ranked
            </div>
            <ol className="space-y-1 text-sm">
              {ranking.map((d, i) => (
                <li
                  key={String(d.id) + i}
                  className="flex items-center justify-between gap-2 cursor-pointer hover:text-eco-accent"
                  onClick={() => setSelected(String(d.id))}
                >
                  <span className="truncate text-eco-muted">
                    {i + 1}. {d.name}
                  </span>
                  <span className="font-medium text-eco-text">
                    {d.value.toLocaleString()}
                  </span>
                </li>
              ))}
              {ranking.length === 0 && (
                <li className="text-eco-muted">No data</li>
              )}
            </ol>
          </div>
        )}

        {isPoints && (
          <div className="rounded-lg border border-eco-border bg-eco-card p-4">
            <div className="mb-2 text-sm font-semibold text-eco-text">
              Events ({events.length})
            </div>
            <ul className="max-h-72 space-y-1 overflow-auto text-sm">
              {events.map((ev: any, i: number) => (
                <li
                  key={i}
                  className="flex gap-2 rounded px-1 py-1 text-eco-muted hover:bg-eco-dark/40"
                >
                  <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-eco-accent/20 text-[10px] font-bold text-eco-accent">
                    {i + 1}
                  </span>
                  <span>
                    <span className="text-eco-text">{ev.title}</span>
                    <span className="ml-1 text-xs">
                      · {ev.category} · {ev.date ? ev.date.slice(0, 10) : ""}
                    </span>
                  </span>
                </li>
              ))}
              {events.length === 0 && (
                <li className="text-eco-muted">No events for this year</li>
              )}
            </ul>
          </div>
        )}

        {isSimulation && METRICS_BY_SLUG[slug]?.description && (
          <div className="rounded-lg border border-eco-border bg-eco-card p-4">
            <div className="mb-1 text-sm font-semibold text-eco-text">
              {labelOf(slug)}
            </div>
            <p className="text-sm text-eco-muted">
              {METRICS_BY_SLUG[slug].description}
            </p>
          </div>
        )}

        {data?.seriesData && data.seriesData.length > 0 && (
          <div className="rounded-lg border border-eco-border bg-eco-card p-4">
            <div className="mb-2 text-sm font-semibold text-eco-text">
              Yearly trend
            </div>
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={data.seriesData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="year" stroke="#64748b" fontSize={10} />
                <YAxis stroke="#64748b" fontSize={10} width={40} />
                <RTooltip
                  contentStyle={{
                    background: "#0b1220",
                    border: "1px solid #1e293b",
                    fontSize: 12,
                  }}
                  labelStyle={{ color: "#e2e8f0" }}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke="#22d3ee"
                  dot={false}
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </aside>

      {tooltip && (
        <div
          className="pointer-events-none fixed z-50 rounded-md border border-eco-border bg-eco-card px-3 py-2 text-xs shadow-lg"
          style={{ left: tooltip.x + 12, top: tooltip.y + 12 }}
        >
          <div className="font-semibold text-eco-text">{tooltip.title}</div>
          {tooltip.lines.map((l, i) => (
            <div key={i} className="text-eco-muted">
              {l}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
