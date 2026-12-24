import type { PDFPageProxy } from 'pdfjs-dist';
import type { Box, TextRun } from './types';

type Matrix = [number, number, number, number, number, number];

function multiply(m: readonly number[], n: readonly number[]): Matrix {
  return [
    m[0]! * n[0]! + m[2]! * n[1]!,
    m[1]! * n[0]! + m[3]! * n[1]!,
    m[0]! * n[2]! + m[2]! * n[3]!,
    m[1]! * n[2]! + m[3]! * n[3]!,
    m[0]! * n[4]! + m[2]! * n[5]! + m[4]!,
    m[1]! * n[4]! + m[3]! * n[5]! + m[5]!,
  ];
}

/** Box around a run that starts at (ox, oy) and reads along `angle`. */
export function boxAlong(ox: number, oy: number, len: number, size: number, angle: number): Box {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  // Screen "up" for the glyphs is the baseline direction turned a quarter turn anticlockwise.
  const vx = uy;
  const vy = -ux;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const a of [0, len]) {
    for (const b of [-0.22 * size, 0.78 * size]) {
      xs.push(ox + ux * a + vx * b);
      ys.push(oy + uy * a + vy * b);
    }
  }
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** A part of a run, by character position. Good enough for drawing lettering, which is close to monospaced. */
export function sliceRun(run: TextRun, from: number, to: number): TextRun {
  const n = Math.max(1, run.str.length);
  const start = (from / n) * run.len;
  const len = ((to - from) / n) * run.len;
  const ux = Math.cos(run.angle);
  const uy = Math.sin(run.angle);
  const vx = uy;
  const vy = -ux;
  // Back from the centre to the origin of the baseline.
  const ox = run.cx - (ux * run.len) / 2 - vx * 0.28 * run.size;
  const oy = run.cy - (uy * run.len) / 2 - vy * 0.28 * run.size;
  const box = boxAlong(ox + ux * start, oy + uy * start, len, run.size, run.angle);
  return {
    str: run.str.slice(from, to),
    cx: box.x + box.w / 2,
    cy: box.y + box.h / 2,
    len,
    size: run.size,
    angle: run.angle,
    box,
  };
}

export async function readRuns(page: PDFPageProxy): Promise<TextRun[]> {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const runs: TextRun[] = [];
  for (const item of content.items) {
    if (!('str' in item)) continue;
    const str = item.str;
    if (!str.trim()) continue;
    const m = multiply(viewport.transform, item.transform as number[]);
    const size = Math.hypot(m[2], m[3]) || Math.hypot(m[0], m[1]);
    if (!(size > 0)) continue;
    const angle = Math.atan2(m[1], m[0]);
    const len = item.width > 0 ? item.width : str.length * size * 0.55;
    // Trim spaces at either end without moving the letters.
    const lead = str.length - str.trimStart().length;
    const text = str.trim();
    const step = len / str.length;
    const ox = m[4] + Math.cos(angle) * lead * step;
    const oy = m[5] + Math.sin(angle) * lead * step;
    const box = boxAlong(ox, oy, text.length * step, size, angle);
    runs.push({
      str: text,
      cx: box.x + box.w / 2,
      cy: box.y + box.h / 2,
      len: text.length * step,
      size,
      angle,
      box,
    });
  }
  return runs;
}
