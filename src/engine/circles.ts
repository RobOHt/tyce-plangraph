import type { PDFPageProxy } from 'pdfjs-dist';
import type { Circle } from './types';

type Matrix = [number, number, number, number, number, number];

const mul = (m: Matrix, n: ArrayLike<number>): Matrix => [
  m[0] * n[0]! + m[2] * n[1]!,
  m[1] * n[0]! + m[3] * n[1]!,
  m[0] * n[2]! + m[2] * n[3]!,
  m[1] * n[2]! + m[3] * n[3]!,
  m[0] * n[4]! + m[2] * n[5]! + m[4],
  m[1] * n[4]! + m[3] * n[5]! + m[5],
];

/** The numeric codes pdf.js uses for the operators this file reads. */
export interface OpCodes {
  save: number;
  restore: number;
  transform: number;
  constructPath: number;
  fill: number;
  eoFill: number;
  fillStroke: number;
  eoFillStroke: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
}

export interface Line {
  x: number;
  y: number;
  len: number;
  /** Its direction, in radians. */
  turn: number;
}

/** Two strokes of the same length that meet in a point, which is how an open arrow is drawn. */
export interface Tip {
  x: number;
  y: number;
  /** Where it points, in radians. */
  turn: number;
  /** Length of one stroke. */
  arm: number;
}

export interface Shapes {
  circles: Circle[];
  /** How many paths there are on the page. */
  paths: number;
  lines: Line[];
  strokes: number[];
  tips: Tip[];
}

interface Arc {
  cx: number;
  cy: number;
  r: number;
  /** Which of 24 slices of the circle this piece covers. */
  slices: number;
}

/** Fits a circle to points that should lie on one, and returns null when they do not. */
function fit(points: number[]): { cx: number; cy: number; r: number } | null {
  const n = points.length / 2;
  if (n < 3) return null;
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0;
  const ox = points[0]!, oy = points[1]!;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]! - ox, y = points[i + 1]! - oy, z = x * x + y * y;
    sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; sz += z;
  }
  const a = sxx - (sx * sx) / n, b = sxy - (sx * sy) / n, c = syy - (sy * sy) / n;
  const d = (sxz - (sx * sz) / n) / 2, e = (syz - (sy * sz) / n) / 2;
  const det = a * c - b * b;
  if (Math.abs(det) < 1e-6) return null;
  const x = (d * c - b * e) / det, y = (a * e - b * d) / det;
  const cx = x + ox, cy = y + oy;
  let r = 0;
  for (let i = 0; i < points.length; i += 2) r += Math.hypot(points[i]! - cx, points[i + 1]! - cy);
  r /= n;
  for (let i = 0; i < points.length; i += 2) {
    if (Math.abs(Math.hypot(points[i]! - cx, points[i + 1]! - cy) - r) > Math.max(0.35, r * 0.03)) return null;
  }
  return { cx, cy, r };
}

/**
 * Finds the circles, squares and triangles drawn on a sheet. CAD programs draw a circle as four curves, as many short lines, or
 * as separate pieces, so every piece that fits a circle is kept and pieces are added up afterwards.
 */
export async function readShapes(page: PDFPageProxy, codes: OpCodes, minR = 5, maxR = 60): Promise<Shapes> {
  const ops = await page.getOperatorList();
  let m = page.getViewport({ scale: 1 }).transform as unknown as Matrix;
  const stack: Matrix[] = [];
  const arcs: Arc[] = [];
  // Some programs draw a circle as dozens of separate short strokes, one after the other.
  let chain: number[] = [];
  // Small solid shapes, which is how the arrowhead on a marker is drawn.
  const solids: { x: number; y: number }[] = [];
  const solid = new Set([codes.fill, codes.eoFill, codes.fillStroke, codes.eoFillStroke]);
  let paths = 0;
  // Straight lines about as long as a marker is wide. One through the middle is what divides a marker in two.
  const lines: Line[] = [];
  // The middle of every small path, as x and y one after the other. Lettering that is drawn as lines is made of those.
  const strokes: number[] = [];
  const boxes: Circle[] = [];
  // Short strokes by where they end, to find the ones that meet.
  const ends = new Map<string, { x: number; y: number; dx: number; dy: number; len: number }[]>();
  const meet = (x: number, y: number, dx: number, dy: number, len: number) => {
    const k = `${Math.round(x * 2)},${Math.round(y * 2)}`;
    const at = ends.get(k);
    if (at) at.push({ x, y, dx, dy, len });
    else ends.set(k, [{ x, y, dx, dy, len }]);
  };
  const endChain = () => {
    if (chain.length >= 10) arcsAlong(chain, arcs, minR, maxR);
    box(chain, boxes, minR, maxR);
    chain = [];
  };

  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    if (fn === codes.save) stack.push(m);
    else if (fn === codes.restore) m = stack.pop() ?? m;
    else if (fn === codes.transform) m = mul(m, args);
    else if (fn === codes.paintFormXObjectBegin) {
      stack.push(m);
      if (args?.[0]) m = mul(m, args[0]);
    } else if (fn === codes.paintFormXObjectEnd) m = stack.pop() ?? m;
    else if (fn === codes.constructPath) {
      paths++;
      const data = args?.[1]?.[0] as ArrayLike<number> | undefined;
      const mm = args?.[2] as ArrayLike<number> | undefined;
      if (!data) continue;
      if (mm && Math.max(mm[2]! - mm[0]!, mm[3]! - mm[1]!) * Math.hypot(m[0], m[1]) < 12) {
        const x = (mm[0]! + mm[2]!) / 2, y = (mm[1]! + mm[3]!) / 2;
        strokes.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
      }
      if (mm && solid.has(args[0])) {
        const x = (mm[0]! + mm[2]!) / 2, y = (mm[1]! + mm[3]!) / 2;
        const span = Math.max(mm[2]! - mm[0]!, mm[3]! - mm[1]!) * Math.hypot(m[0], m[1]);
        if (span > 2 && span < maxR * 2) solids.push({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
      }
      if (data.length === 6 && data[0] === 0 && data[3] === 1) {
        const ax = m[0] * data[1]! + m[2] * data[2]! + m[4], ay = m[1] * data[1]! + m[3] * data[2]! + m[5];
        const bx = m[0] * data[4]! + m[2] * data[5]! + m[4], by = m[1] * data[4]! + m[3] * data[5]! + m[5];
        const len = Math.hypot(bx - ax, by - ay);
        if (len > minR * 2 && len < maxR * 2) lines.push({ x: (ax + bx) / 2, y: (ay + by) / 2, len, turn: Math.atan2(by - ay, bx - ax) });
        if (len > 5 && len < 32) {
          meet(ax, ay, bx - ax, by - ay, len);
          meet(bx, by, ax - bx, ay - by, len);
        }
        if (len < 0.3 || len > maxR * 1.5) { endChain(); continue; }
        const n = chain.length;
        const near = (x: number, y: number) => n > 0 && Math.hypot(chain[n - 2]! - x, chain[n - 1]! - y) < 0.3;
        // The first stroke may have been drawn away from the second.
        if (n === 4 && !near(ax, ay) && !near(bx, by)) {
          const back = [chain[2]!, chain[3]!, chain[0]!, chain[1]!];
          if (Math.min(Math.hypot(back[2]! - ax, back[3]! - ay), Math.hypot(back[2]! - bx, back[3]! - by)) < 0.3) chain = back;
        }
        if (near(ax, ay)) chain.push(bx, by);
        else if (near(bx, by)) chain.push(ax, ay);
        else { endChain(); chain.push(ax, ay, bx, by); }
        continue;
      }
      if (data.length < 9) continue;
      if (data.length === 9 && data[0] === 0 && data[3] === 1 && data[6] === 1) {
        const [ax, ay, bx, by, cx, cy] = [1, 4, 7].flatMap((q) => [m[0] * data[q]! + m[2] * data[q + 1]! + m[4], m[1] * data[q]! + m[3] * data[q + 1]! + m[5]]) as [number, number, number, number, number, number];
        const a = Math.hypot(ax - bx, ay - by), c = Math.hypot(cx - bx, cy - by);
        if (a > 5 && a < 32 && c > 5 && c < 32) {
          meet(bx, by, ax - bx, ay - by, a);
          meet(bx, by, cx - bx, cy - by, c);
        }
      }
      const k = Math.hypot(m[0], m[1]);
      if (mm) {
        const span = Math.max(mm[2]! - mm[0]!, mm[3]! - mm[1]!) * k;
        if (span > maxR * 2.1 || span < 1.5) continue;
      }
      collect(data, m, arcs, boxes, minR, maxR);
    }
  }
  endChain();
  const tips = tipsOf(ends);
  const circles = [...join(arcs), ...boxes].map((c) => {
    const pointers = solids
      .filter((p) => { const d = Math.hypot(p.x - c.cx, p.y - c.cy); return d > c.r * 0.8 && d < c.r * 1.5; })
      .map((p) => Math.atan2(p.y - c.cy, p.x - c.cx));
    // An open arrow points straight away from the middle.
    if (!c.corners) {
      for (const t of tips) {
        const d = Math.hypot(t.x - c.cx, t.y - c.cy), out = Math.atan2(t.y - c.cy, t.x - c.cx);
        if (d > c.r * 1.15 && d < c.r * 1.75 && Math.cos(t.turn - out) > 0.97) pointers.push(out);
      }
    }
    return pointers.length ? { ...c, pointers } : c;
  });
  return { circles, paths, lines, strokes, tips };
}

function tipsOf(ends: Map<string, { x: number; y: number; dx: number; dy: number; len: number }[]>): Tip[] {
  const out: Tip[] = [];
  for (const at of ends.values()) {
    if (at.length < 2 || at.length > 4) continue;
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) {
        const a = at[i]!, b = at[j]!;
        const cos = (a.dx * b.dx + a.dy * b.dy) / (a.len * b.len);
        if (Math.abs(a.len - b.len) > a.len * 0.1 || cos < -0.65 || cos > 0.6) continue;
        out.push({ x: a.x, y: a.y, turn: Math.atan2(-(a.dy / a.len + b.dy / b.len), -(a.dx / a.len + b.dx / b.len)), arm: a.len });
      }
    }
  }
  return out;
}

/** Finds the stretches of a line that run along a circle. */
function arcsAlong(pts: number[], arcs: Arc[], minR: number, maxR: number): void {
  const n = pts.length / 2;
  let i = 0;
  while (i + 5 <= n) {
    let end = i + 5;
    let c = fit(pts.slice(i * 2, end * 2));
    if (!c || c.r < minR || c.r > maxR) { i++; continue; }
    while (end < n) {
      const next = fit(pts.slice(i * 2, (end + 1) * 2));
      if (!next || next.r < minR || next.r > maxR) break;
      c = next;
      end++;
    }
    arcs.push({ ...c, slices: cover(pts.slice(i * 2, end * 2), c) });
    i = end - 1;
  }
}

/** Keeps a closed line that is a square or a triangle with equal sides. Some offices use those as markers. */
function box(pts: number[], boxes: Circle[], minR: number, maxR: number): void {
  const n = pts.length / 2 - 1;
  if ((n !== 3 && n !== 4) || Math.hypot(pts[0]! - pts[n * 2]!, pts[1]! - pts[n * 2 + 1]!) > 0.5) return;
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += pts[i * 2]! / n; cy += pts[i * 2 + 1]! / n; }
  const far: number[] = [], side: number[] = [];
  for (let i = 0; i < n; i++) {
    far.push(Math.hypot(pts[i * 2]! - cx, pts[i * 2 + 1]! - cy));
    side.push(Math.hypot(pts[i * 2 + 2]! - pts[i * 2]!, pts[i * 2 + 3]! - pts[i * 2 + 1]!));
  }
  const r = far.reduce((a, b) => a + b) / n;
  // A triangle need not be exact, but a door tag or a table cell that is a little wider than high is not a square.
  const loose = n === 3 ? 0.2 : 0.06;
  const even = (v: number[]) => { const mean = v.reduce((a, b) => a + b) / n; return v.every((x) => Math.abs(x - mean) < mean * loose); };
  if (r < minR || r > maxR || !even(far) || !even(side)) return;
  if (boxes.some((q) => q.corners === n && Math.hypot(q.cx - cx, q.cy - cy) < 1.2 && Math.abs(q.r - r) < 1.2)) return;
  boxes.push({ cx, cy, r, corners: n, facing: Math.atan2((pts[1]! + pts[3]!) / 2 - cy, (pts[0]! + pts[2]!) / 2 - cx) });
}

function collect(data: ArrayLike<number>, m: Matrix, arcs: Arc[], boxes: Circle[], minR: number, maxR: number): void {
  let pts: number[] = [];
  // Stretches of curves, each with where it starts and ends in the list of points.
  let bends: [number, number][] = [];
  let x = 0, y = 0;
  const put = (px: number, py: number) => pts.push(m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]);
  const bend = (from: number) => {
    const last = bends[bends.length - 1];
    if (last && last[1] === from) last[1] = pts.length;
    else bends.push([Math.max(0, from - 2), pts.length]);
  };
  const flush = () => {
    // Closing a line back to its start is not always written out.
    if ((pts.length === 6 || pts.length === 8) && Math.hypot(pts[0]! - pts[pts.length - 2]!, pts[1]! - pts[pts.length - 1]!) > 0.5) pts.push(pts[0]!, pts[1]!);
    box(pts, boxes, minR, maxR);
    if (pts.length >= 10) {
      const c = fit(pts);
      if (c && c.r >= minR && c.r <= maxR) arcs.push({ ...c, slices: cover(pts, c) });
      // Half of a marker is sometimes drawn in one go with the edge of its pointer.
      else if (!c && bends.length > 0) {
        for (const [from, to] of bends) {
          const part = pts.slice(from, to), b = part.length >= 10 ? fit(part) : null;
          if (b && b.r >= minR && b.r <= maxR) arcs.push({ ...b, slices: cover(part, b) });
        }
      }
    }
    bends = [];
    pts = [];
  };
  for (let i = 0; i < data.length; ) {
    const op = data[i++]!;
    if (op === 0) {
      flush();
      x = data[i++]!; y = data[i++]!;
      put(x, y);
    } else if (op === 1) {
      x = data[i++]!; y = data[i++]!;
      put(x, y);
    } else if (op === 2) {
      const [x1, y1, x2, y2, x3, y3] = [data[i++]!, data[i++]!, data[i++]!, data[i++]!, data[i++]!, data[i++]!];
      const from = pts.length;
      for (const t of [0.25, 0.5, 0.75, 1]) {
        const u = 1 - t;
        put(u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3);
      }
      bend(from);
      x = x3; y = y3;
    } else if (op === 3) {
      const [x1, y1, x2, y2] = [data[i++]!, data[i++]!, data[i++]!, data[i++]!];
      const from = pts.length;
      for (const t of [0.5, 1]) {
        const u = 1 - t;
        put(u * u * x + 2 * u * t * x1 + t * t * x2, u * u * y + 2 * u * t * y1 + t * t * y2);
      }
      bend(from);
      x = x2; y = y2;
    }
  }
  flush();
}

const SLICES = 24;

/** The slices a line passes through. The corners of a box lie on a circle too, so long steps do not count. */
function cover(pts: number[], c: { cx: number; cy: number }): number {
  let bits = 0;
  const turn = (px: number, py: number) => (Math.atan2(py - c.cy, px - c.cx) / (2 * Math.PI) + 1) % 1;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const from = turn(pts[i]!, pts[i + 1]!), to = turn(pts[i + 2]!, pts[i + 3]!);
    const apart = Math.abs(from - to);
    if (Math.min(apart, 1 - apart) > 0.13) continue;
    const a = Math.floor(from * SLICES), b = Math.floor(to * SLICES);
    const step = (b - a + SLICES) % SLICES <= SLICES / 2 ? 1 : -1;
    for (let s = a, n = 0; n <= SLICES / 2; s = (s + step + SLICES) % SLICES, n++) {
      bits |= 1 << s;
      if (s === b) break;
    }
  }
  return bits;
}

/** Adds up pieces that share a centre and radius. Two thirds of the way round counts as a circle. */
function join(arcs: Arc[]): Circle[] {
  const groups: Arc[] = [];
  const grid = new Map<string, Arc[]>();
  for (const a of arcs) {
    const gx = Math.round(a.cx / 4), gy = Math.round(a.cy / 4);
    let hit: Arc | undefined;
    for (let dx = -1; dx <= 1 && !hit; dx++)
      for (let dy = -1; dy <= 1 && !hit; dy++)
        hit = grid.get(`${gx + dx},${gy + dy}`)?.find((g) => Math.hypot(g.cx - a.cx, g.cy - a.cy) < 1.2 && Math.abs(g.r - a.r) < 1.2);
    if (hit) hit.slices |= a.slices;
    else {
      const g = { ...a };
      groups.push(g);
      const key = `${gx},${gy}`;
      grid.set(key, [...(grid.get(key) ?? []), g]);
    }
  }
  const bitCount = (n: number) => { let c = 0; while (n) { n &= n - 1; c++; } return c; };
  return groups.filter((g) => bitCount(g.slices) >= 16).map(({ cx, cy, r }) => ({ cx, cy, r }));
}
