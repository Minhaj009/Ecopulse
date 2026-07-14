"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const COLS = 72;
const ROWS = 44;
const CELL = 14;
const IGNITE_PROB = 0.22;
const SPREAD_PROB = 0.34;
const BURN_DURATION = 14;
const STEP_MS = 110;

type Cell = {
  fuel: number;
  state: 0 | 1 | 2;
  burn: number;
  ignited: boolean;
};

type Wind = { dx: number; dy: number };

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

function makeGrid(): Cell[][] {
  const grid: Cell[][] = [];
  for (let y = 0; y < ROWS; y++) {
    const row: Cell[] = [];
    for (let x = 0; x < COLS; x++) {
      const base = 0.25 + 0.55 * Math.exp(-Math.pow((y - ROWS * 0.32) / (ROWS * 0.34), 2));
      const noise = (Math.sin(x * 0.7) + Math.cos(y * 0.9) + Math.sin((x + y) * 0.45)) / 3;
      const fuel = Math.max(0, Math.min(1, base + noise * 0.18));
      row.push({ fuel, state: 0, burn: 0, ignited: false });
    }
    grid.push(row);
  }
  return grid;
}

function radialBlob(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  inner: string,
  outer: string,
) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

function fireColors(t: number): [string, string] {
  const cg = Math.round(170 + 80 * t);
  const cb = Math.round(70 + 120 * t);
  const er = Math.round(230 - 70 * t);
  const eg = Math.round(60 + 50 * t);
  const eb = Math.round(20 + 20 * t);
  return [`rgba(255,${cg},${cb},0.92)`, `rgba(${er},${eg},${eb},0)`];
}

function vegColor(fuel: number): [number, number, number] {
  if (fuel < 0.35) return [46, 64, 47];
  if (fuel < 0.6) return [43, 88, 53];
  return [51, 112, 58];
}

export default function WildfireSimulation() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bufRef = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef<Cell[][]>(makeGrid());
  const rafRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const lastStepRef = useRef(0);
  const [running, setRunning] = useState(false);
  const [stats, setStats] = useState({ burning: 0, burnt: 0, pct: 0 });

  const computeStats = useCallback(() => {
    const grid = gridRef.current;
    let burning = 0;
    let burnt = 0;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (grid[y][x].state === 1) burning++;
        else if (grid[y][x].state === 2) burnt++;
      }
    }
    const total = ROWS * COLS;
    setStats({ burning, burnt, pct: Math.round(((burnt + burning) / total) * 100) });
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const grid = gridRef.current;
    const W = canvas.width;
    const H = canvas.height;
    const cw = W / COLS;
    const ch = H / ROWS;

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
        const c = grid[y][x];
        const [r, g, b] = vegColor(c.fuel);
        const i = (y * COLS + x) * 4;
        if (c.state === 2) {
          img.data[i] = 28;
          img.data[i + 1] = 26;
          img.data[i + 2] = 27;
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

    const now = performance.now();

    // Ground smoke / charred haze (soft, drifting upward).
    ctx.save();
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const c = grid[y][x];
        if (c.state !== 2) continue;
        const cx = x * cw + cw / 2;
        const cy = y * ch + ch / 2 - ((now * 0.012 + (x + y) * 4) % (ch * 2.4));
        const sr = CELL * 1.7;
        radialBlob(ctx, cx, cy, sr, "rgba(36,40,48,0.16)", "rgba(36,40,48,0)");
      }
    }
    ctx.restore();

    // Fire (additive glowing blobs that merge into a continuous flame field).
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const c = grid[y][x];
        if (c.state !== 1) continue;
        const flick = 0.82 + Math.random() * 0.32;
        const prog = c.burn / BURN_DURATION;
        const r = CELL * (1.25 + 0.5 * c.fuel) * flick;
        const cx = x * cw + cw / 2;
        const cy = y * ch + ch / 2 - r * 0.18;
        const [ci, co] = fireColors(Math.min(1, prog * 0.6 + 0.4 * flick));
        radialBlob(ctx, cx, cy, r, ci, co);
        radialBlob(ctx, cx, cy, r * 0.4, "rgba(255,244,208,0.95)", "rgba(255,170,70,0)");
      }
    }
    ctx.restore();

    // Soft vignette for depth.
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(2,6,12,0.55)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }, []);

  const step = useCallback(() => {
    const grid = gridRef.current;
    const wind: Wind = { dx: 0.6, dy: -0.35 };
    const next = grid.map((row) => row.map((c) => ({ ...c })));
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const c = grid[y][x];
        if (c.state === 1) {
          c.burn += 1;
          if (c.burn >= BURN_DURATION) c.state = 2;
          continue;
        }
        if (c.state !== 0) continue;
        let p = 0;
        for (const [dx, dy] of NEIGHBORS) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          if (grid[ny][nx].state !== 1) continue;
          const align = (dx * wind.dx + dy * wind.dy) / (Math.hypot(dx, dy) || 1);
          const boost = 1 + Math.max(0, align) * 0.9;
          const diag = dx !== 0 && dy !== 0 ? 0.7 : 1;
          p += SPREAD_PROB * (0.45 + c.fuel) * boost * diag;
        }
        if (p > 0 && Math.random() < Math.min(0.95, p)) {
          next[y][x].state = 1;
          next[y][x].ignited = true;
        }
      }
    }
    gridRef.current = next;
    draw();
    computeStats();
  }, [draw, computeStats]);

  const igniteAt = useCallback(
    (cx: number, cy: number) => {
      const grid = gridRef.current;
      const px = Math.floor((cx / (COLS * CELL)) * COLS);
      const py = Math.floor((cy / (ROWS * CELL)) * ROWS);
      let lit = 0;
      const R = 2;
      for (let y = py - R; y <= py + R; y++) {
        for (let x = px - R; x <= px + R; x++) {
          if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
          if (Math.hypot(x - px, y - py) > R + 0.5) continue;
          grid[y][x].state = 1;
          grid[y][x].ignited = true;
          lit++;
        }
      }
      if (!lit) {
        if (px >= 0 && py >= 0 && px < COLS && py < ROWS) grid[py][px].state = 1;
      }
      draw();
      computeStats();
    },
    [draw, computeStats],
  );

  const reset = useCallback(() => {
    gridRef.current = makeGrid();
    draw();
    computeStats();
  }, [draw, computeStats]);

  const anim = useCallback(
    (t: number) => {
      if (runningRef.current && t - lastStepRef.current >= STEP_MS) {
        lastStepRef.current = t;
        step();
      } else {
        draw();
      }
      rafRef.current = requestAnimationFrame(anim);
    },
    [step, draw],
  );

  useEffect(() => {
    gridRef.current = makeGrid();
    draw();
    computeStats();
  }, [draw, computeStats]);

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
          Wildfire spread · west-to-east wind
          <span className="ml-3 text-amber-400">burning {stats.burning}</span>
          <span className="ml-3 text-slate-400">burnt {stats.burnt}</span>
          <span className="ml-3 text-emerald-400">{stats.pct}% affected</span>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setRunning((r) => !r)}
            className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-sm text-emerald-300 hover:bg-emerald-500/20"
          >
            {running ? "Pause" : "Run"}
          </button>
          <button
            onClick={reset}
            className="rounded-md border border-slate-600 bg-slate-700/40 px-3 py-1 text-sm text-slate-200 hover:bg-slate-700/60"
          >
            Reset
          </button>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        width={COLS * CELL}
        height={ROWS * CELL}
        onMouseDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          igniteAt(e.clientX - rect.left, e.clientY - rect.top);
        }}
        className="w-full rounded-lg border border-[#1e2d47] bg-[#0b1120]"
      />
      <p className="text-xs text-slate-500">Click the terrain to ignite a fire and watch it spread with the wind.</p>
    </div>
  );
}
