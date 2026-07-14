"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const COLS = 64;
const ROWS = 40;
const CELL = 16;
const STEP_MS = 90;

type Pt = [number, number];

type Node = { x: number; y: number; cost: number; passable: boolean };

const NEIGHBORS: Array<[number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

const TERRAIN_STOPS: Array<[number, [number, number, number]]> = [
  [1, [49, 130, 206]],
  [2, [56, 189, 248]],
  [3, [52, 211, 153]],
  [4, [250, 204, 21]],
  [5, [239, 68, 68]],
];

function terrainColor(cost: number): [number, number, number] {
  let lo: [number, [number, number, number]] = TERRAIN_STOPS[0];
  let hi: [number, [number, number, number]] = TERRAIN_STOPS[TERRAIN_STOPS.length - 1];
  for (let i = 0; i < TERRAIN_STOPS.length - 1; i++) {
    if (cost >= TERRAIN_STOPS[i][0] && cost <= TERRAIN_STOPS[i + 1][0]) {
      lo = TERRAIN_STOPS[i];
      hi = TERRAIN_STOPS[i + 1];
      break;
    }
  }
  const span = hi[0] - lo[0] || 1;
  const f = (cost - lo[0]) / span;
  return [
    Math.round(lo[1][0] + (hi[1][0] - lo[1][0]) * f),
    Math.round(lo[1][1] + (hi[1][1] - lo[1][1]) * f),
    Math.round(lo[1][2] + (hi[1][2] - lo[1][2]) * f),
  ];
}

function makeTerrain(): Node[][] {
  const grid: Node[][] = [];
  for (let y = 0; y < ROWS; y++) {
    const row: Node[] = [];
    for (let x = 0; x < COLS; x++) {
      const m1 = Math.sin(x * 0.33) * Math.cos(y * 0.27);
      const m2 = Math.sin((x + y) * 0.18);
      const v = (m1 + m2) / 2;
      let cost = 1 + Math.round((v + 1) * 1.6);
      cost = Math.max(1, Math.min(5, cost));
      const passable = !(cost >= 5 && Math.random() < 0.25);
      row.push({ x, y, cost, passable });
    }
    grid.push(row);
  }
  return grid;
}

function key(p: Pt): number {
  return p[1] * COLS + p[0];
}

function heuristic(a: Pt, b: Pt): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function dijkstra(nodes: Node[][], start: Pt, goal: Pt): Pt[] | null {
  const dist = new Map<number, number>();
  const prev = new Map<number, Pt>();
  const visited = new Set<number>();
  const startK = key(start);
  dist.set(startK, 0);
  const pq: Array<{ p: Pt; d: number }> = [{ p: start, d: 0 }];
  while (pq.length) {
    pq.sort((a, b) => a.d - b.d);
    const { p } = pq.shift() as { p: Pt; d: number };
    const curK = key(p);
    if (visited.has(curK)) continue;
    visited.add(curK);
    if (curK === key(goal)) break;
    for (const [dx, dy] of NEIGHBORS) {
      const nx = p[0] + dx;
      const ny = p[1] + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const node = nodes[ny][nx];
      if (!node.passable) continue;
      const stepCost = node.cost + (dx !== 0 && dy !== 0 ? 0.414 : 0);
      const nd = (dist.get(curK) ?? Infinity) + stepCost;
      const nk = key([nx, ny]);
      if (nd < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nd);
        prev.set(nk, p);
        pq.push({ p: [nx, ny], d: nd });
      }
    }
  }
  if (!visited.has(key(goal))) return null;
  const path: Pt[] = [];
  let cur: Pt | undefined = goal;
  while (cur) {
    path.unshift(cur);
    cur = prev.get(key(cur));
  }
  return path;
}

function nowMs(): number {
  if (typeof performance !== "undefined") return performance.now();
  return 0;
}

export default function ResourceRouting() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bufRef = useRef<HTMLCanvasElement | null>(null);
  const terrainRef = useRef<Node[][]>(makeTerrain());
  const pathRef = useRef<Pt[]>([]);
  const depotRef = useRef<Pt>([2, 2]);
  const hubRef = useRef<Pt>([COLS - 3, ROWS - 3]);
  const progressRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const lastStepRef = useRef(0);
  const [running, setRunning] = useState(false);
  const [legCost, setLegCost] = useState(0);
  const [progress, setProgress] = useState(0);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const terrain = terrainRef.current;
    const path = pathRef.current;
    const prog = progressRef.current;
    const W = canvas.width;
    const H = canvas.height;
    const cw = W / COLS;
    const ch = H / ROWS;
    const now = nowMs();

    let buf = bufRef.current;
    if (!buf) {
      buf = document.createElement("canvas");
      buf.width = COLS;
      buf.height = ROWS;
      bufRef.current = buf;
    }
    const bctx = buf.getContext("2d");
    if (!bctx) return;
    const img = bctx.createImageData(COLS, ROWS);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const n = terrain[y][x];
        const [r, g, b] = terrainColor(n.cost);
        const i = (y * COLS + x) * 4;
        if (!n.passable) {
          img.data[i] = 120;
          img.data[i + 1] = 53;
          img.data[i + 2] = 15;
        } else {
          img.data[i] = r;
          img.data[i + 1] = g;
          img.data[i + 2] = b;
        }
        img.data[i + 3] = 255;
      }
    }
    bctx.putImageData(img, 0, 0);

    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(buf, 0, 0, W, H);

    const cellCenter = (p: Pt): [number, number] => [p[0] * cw + cw / 2, p[1] * ch + ch / 2];

    if (path.length > 1) {
      const strokeSeg = (from: number, to: number) => {
        ctx.beginPath();
        for (let i = from; i < to; i++) {
          const [cx, cy] = cellCenter(path[i]);
          if (i === from) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        }
      };
      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      const w = Math.max(2, CELL * 0.16);

      // Planned route halo.
      ctx.strokeStyle = "rgba(56,189,248,0.22)";
      ctx.lineWidth = w;
      ctx.shadowColor = "rgba(56,189,248,0.5)";
      ctx.shadowBlur = 6;
      strokeSeg(0, path.length);
      ctx.stroke();

      // Animated flow dashes (always moving).
      ctx.shadowBlur = 10;
      ctx.shadowColor = "rgba(52,211,153,0.85)";
      ctx.strokeStyle = "rgba(52,211,153,0.9)";
      ctx.lineWidth = w;
      ctx.setLineDash([10, 14]);
      ctx.lineDashOffset = -((now / 40) % 24);
      strokeSeg(0, path.length);
      ctx.stroke();
      ctx.setLineDash([]);

      // Travelled portion (warm solid).
      const trav = Math.min(prog, path.length - 1);
      if (trav > 0) {
        ctx.shadowColor = "rgba(251,191,36,0.9)";
        ctx.shadowBlur = 14;
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = w * 1.15;
        strokeSeg(0, trav + 1);
        ctx.stroke();
      }
      ctx.restore();

      // Convoy orb.
      if (prog < path.length) {
        const [cx, cy] = cellCenter(path[Math.min(prog, path.length - 1)]);
        ctx.save();
        ctx.shadowColor = "rgba(248,250,252,0.95)";
        ctx.shadowBlur = 16;
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.arc(cx, cy, CELL * 0.26, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    const pulseRing = (p: Pt, color: string) => {
      const [cx, cy] = cellCenter(p);
      const pulse = (now / 900 + (p[0] + p[1]) * 0.05) % 1;
      ctx.save();
      ctx.globalAlpha = (1 - pulse) * 0.5;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, CELL * 0.4 + pulse * CELL * 1.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 16;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, CELL * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    pulseRing(depotRef.current, "#34d399");
    pulseRing(hubRef.current, "#f59e0b");

    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(2,6,12,0.55)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }, []);

  const recompute = useCallback(() => {
    const nodes = terrainRef.current;
    const start = depotRef.current;
    const goal = hubRef.current;
    nodes[goal[1]][goal[0]].passable = true;
    const path = dijkstra(nodes, start, goal);
    pathRef.current = path ?? [];
    progressRef.current = 0;
    setProgress(0);
    let cost = 0;
    if (path) {
      for (const [x, y] of path) cost += nodes[y][x].cost;
    }
    setLegCost(Math.round(cost));
    draw();
  }, [draw]);

  const anim = useCallback(
    (t: number) => {
      if (runningRef.current && t - lastStepRef.current >= STEP_MS) {
        lastStepRef.current = t;
        if (progressRef.current < pathRef.current.length - 1) {
          progressRef.current += 1;
          setProgress(progressRef.current);
        } else {
          runningRef.current = false;
          setRunning(false);
        }
      }
      draw();
      rafRef.current = requestAnimationFrame(anim);
    },
    [draw],
  );

  useEffect(() => {
    recompute();
  }, [recompute]);

  useEffect(() => {
    runningRef.current = running;
    if (running) lastStepRef.current = 0;
  }, [running]);

  useEffect(() => {
    rafRef.current = requestAnimationFrame(anim);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [anim]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="text-sm text-slate-300">
          Resource routing · Dijkstra cost path
          <span className="ml-3 text-emerald-400">leg cost {legCost}</span>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setRunning((r) => !r)}
            className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-sm text-emerald-300 hover:bg-emerald-500/20"
          >
            {running ? "Pause" : "Dispatch"}
          </button>
          <button
            onClick={recompute}
            className="rounded-md border border-slate-600 bg-slate-700/40 px-3 py-1 text-sm text-slate-200 hover:bg-slate-700/60"
          >
            Re-route
          </button>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        width={COLS * CELL}
        height={ROWS * CELL}
        className="w-full rounded-lg border border-[#1e2d47] bg-[#0b1120]"
      />
      <p className="text-xs text-slate-500">
        <span className="text-emerald-400">●</span> depot · <span className="text-amber-400">●</span> relief hub — dispatch the convoy and watch the flow.
      </p>
    </div>
  );
}
