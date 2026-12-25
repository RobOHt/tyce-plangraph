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

/** Widths of the printable characters in Helvetica, in thousandths of the type size, from space to "~". */
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

export function textWidth(s: string): number {
  let w = 0;
  for (const c of s) w += WIDTHS[c.charCodeAt(0) - 32] ?? 556;
  return w;
}

/**
 * A part of a run, by character position. Drawings are lettered in Arial or something close to it, so its
 * proportions, stretched to the length of the run, put the cut in the right place.
 */
export function sliceRun(run: TextRun, from: number, to: number): TextRun {
  const all = Math.max(1, textWidth(run.str));
  const start = (textWidth(run.str.slice(0, from)) / all) * run.len;
  const len = (textWidth(run.str.slice(from, to)) / all) * run.len;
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

/**
 * Some files hold a font without the table that says which glyph is which letter. In most of those the codes are
 * the letters moved down by 29, so that a "2" comes out as a control character. A font is taken for one of those
 * when it has such characters and more of its text turns into letters and digits by moving them back up.
 */
function shiftedFonts(items: { str: string; fontName?: string }[]): Set<string | undefined> {
  const all = new Map<string | undefined, { odd: boolean; plain: number; moved: number }>();
  const plain = (s: string) => s.replace(/[^A-Za-z\d ]/g, '').length;
  for (const { str, fontName } of items) {
    const f = all.get(fontName) ?? { odd: false, plain: 0, moved: 0 };
    // eslint-disable-next-line no-control-regex
    f.odd ||= /[\x03-\x08\x0e-\x1f]/.test(str);
    f.plain += plain(str);
    f.moved += plain(unshift(str));
    all.set(fontName, f);
  }
  return new Set([...all].filter(([, f]) => f.odd && f.moved > f.plain).map(([name]) => name));
}

export function unshift(s: string): string {
  return s.replace(/[^\s]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 29));
}

export async function readRuns(page: PDFPageProxy): Promise<TextRun[]> {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const runs: TextRun[] = [];
  const shifted = shiftedFonts(content.items.flatMap((i) => ('str' in i ? [i] : [])));
  for (const item of content.items) {
    if (!('str' in item)) continue;
    // Some programs use a special hyphen, or a space that does not break.
    const str = (shifted.has(item.fontName) ? unshift(item.str) : item.str).replace(/[\u2010-\u2012\u2212\u00ad]/g, '-').replace(/\u00a0/g, ' ');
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
  return joinRuns(runs);
}

/**
 * Some programs place every word, or every letter, on its own. Pieces that follow one another on the
 * same line, in the same type, are one run.
 */
export function joinRuns(runs: TextRun[]): TextRun[] {
  const at = runs.map((r, i) => {
    const ux = Math.cos(r.angle), uy = Math.sin(r.angle);
    return { r, i, across: -r.cx * uy + r.cy * ux, from: r.cx * ux + r.cy * uy - r.len / 2, turn: Math.round((r.angle * 180) / Math.PI) };
  });
  at.sort((a, b) => a.turn - b.turn || a.across - b.across || a.from - b.from);
  const taken = new Set<number>();
  const out: { run: TextRun; order: number }[] = [];
  for (let i = 0; i < at.length; i++) {
    if (taken.has(i)) continue;
    const first = at[i]!;
    // Everything on this line, from left to right.
    const line = [first];
    for (let j = i + 1; j < at.length; j++) {
      const b = at[j]!;
      if (b.turn !== first.turn || b.across - first.across > first.r.size * 0.12) break;
      if (!taken.has(j) && Math.abs(b.r.size - first.r.size) < first.r.size * 0.06) line.push(b);
    }
    line.sort((a, b) => a.from - b.from);
    const start = line.indexOf(first);
    let cur = first;
    let str = first.r.str;
    let end = first.from + first.r.len;
    const used = [first];
    for (let j = start + 1; j < line.length; j++) {
      const b = line[j]!;
      const gap = b.from - end;
      if (gap < -0.15 * first.r.size) continue;
      if (gap > 0.62 * first.r.size) break;
      str += (gap > 0.16 * first.r.size ? ' ' : '') + b.r.str;
      end = b.from + b.r.len;
      used.push(b);
      cur = b;
    }
    if (used.length === 1) {
      out.push({ run: first.r, order: first.i });
      taken.add(i);
      continue;
    }
    for (const u of used) taken.add(at.indexOf(u));
    const len = end - first.from;
    const ux = Math.cos(first.r.angle), uy = Math.sin(first.r.angle);
    const vx = uy, vy = -ux;
    const ox = first.r.cx - (ux * first.r.len) / 2 - vx * 0.28 * first.r.size, oy = first.r.cy - (uy * first.r.len) / 2 - vy * 0.28 * first.r.size;
    const box = boxAlong(ox, oy, len, first.r.size, first.r.angle);
    out.push({ run: { str, cx: box.x + box.w / 2, cy: box.y + box.h / 2, len, size: first.r.size, angle: first.r.angle, box }, order: Math.max(first.i, cur.i) });
  }
  // Keep the order of painting, because what is printed later covers what is under it.
  return out.sort((a, b) => a.order - b.order).map((o) => o.run);
}

/**
 * A letter or number with a later one printed right on top of it was replaced by the later one. A bare dash replaces
 * nothing: programs leave dashes behind in markers that were filled in, sometimes several.
 */
export function withoutCovered(runs: TextRun[]): TextRun[] {
  const dash = (r: TextRun) => /^-+$/.test(r.str);
  const short = runs.map((r, i) => ({ r, i })).filter(({ r }) => r.str.length <= 7 && !/\s/.test(r.str));
  const at = new Map<string, { r: TextRun; i: number }[]>();
  const cell = (v: number) => Math.floor(v / 12);
  for (const s of short) {
    const k = `${cell(s.r.cx)},${cell(s.r.cy)}`;
    at.set(k, [...(at.get(k) ?? []), s]);
  }
  const covered = new Set<number>();
  for (const { r, i } of short) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const o of at.get(`${cell(r.cx) + dx},${cell(r.cy) + dy}`) ?? []) {
          if (o.i === i || Math.abs(o.r.size - r.size) > r.size * 0.2 || Math.abs(o.r.cy - r.cy) > r.size * 0.4 || Math.abs(o.r.angle - r.angle) > 0.1) continue;
          if (Math.abs(o.r.cx - r.cx) > (dash(r) || dash(o.r) ? Math.max(o.r.len, r.len) * 0.4 : Math.min(o.r.len, r.len) * 0.6)) continue;
          if (dash(r) === dash(o.r) ? o.i > i : dash(r)) covered.add(i);
        }
      }
    }
  }
  return runs.filter((_, i) => !covered.has(i));
}
