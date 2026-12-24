import type { Box, Circle, DetailTitle, PageMarks, TextRun } from './types';

/** What goes in the top of a marker: "4", "12", "B", "A1", "3A". */
export const DETAIL_ID = /^(?:\d{1,2}[A-Z]?|[A-Z]{1,2}\d{0,2})$/;

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

/** The usual size of the lettering in notes. */
export function bodySize(pages: PageMarks[]): number {
  return median(pages.flatMap((p) => p.runs.filter((r) => r.str.length > 3).map((r) => r.size)));
}

export function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Position of `b` seen from `a`, measured along and across a's own baseline. */
export function relative(a: TextRun, b: { cx: number; cy: number }): { along: number; up: number } {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  const ux = Math.cos(a.angle);
  const uy = Math.sin(a.angle);
  return { along: dx * ux + dy * uy, up: dx * uy - dy * ux };
}

export function sameDirection(a: TextRun, b: TextRun): boolean {
  const d = Math.abs(Math.atan2(Math.sin(a.angle - b.angle), Math.cos(a.angle - b.angle)));
  return d < 0.09;
}

/** The runs of text whose middle is inside the circle. */
export function inside(c: Circle, runs: TextRun[]): TextRun[] {
  return runs.filter((r) => Math.hypot(r.cx - c.cx, r.cy - c.cy) < c.r && r.len < c.r * 2.4);
}

function looksLikeName(s: string): boolean {
  const letters = s.replace(/[^A-Za-z]/g, '');
  if (letters.length < 4) return false;
  return letters.replace(/[^A-Z]/g, '').length / letters.length > 0.7;
}

/** All lines of a name, top to bottom: same type, one line apart, lined up on the left. */
function wholeName(line: TextRun, runs: TextRun[]): TextRun[] {
  const starts = (r: TextRun) => relative(line, r).along - r.len / 2 + line.len / 2;
  const next = (from: TextRun, dir: 1 | -1) =>
    runs.find((r) => {
      if (r === from || Math.abs(r.size - line.size) > line.size * 0.04 || !sameDirection(line, r) || Math.abs(starts(r)) > line.size * 0.8) return false;
      const step = relative(from, r).up * dir;
      return step > line.size * 0.7 && step < line.size * 1.5;
    });
  const out = [line];
  for (let r = next(line, 1); r && out.length < 4; r = next(r, 1)) out.unshift(r);
  for (let r = next(line, -1); r && out.length < 4; r = next(r, -1)) out.push(r);
  return out;
}

const SCALE = /\bscale\b|\bn\.?t\.?s\b|not to scale|\d\s*"\s*=\s*\d|^\s*1\s*:\s*\d+/i;

/** A scale printed just under or beside a name is what sets a title apart from a note. */
export function hasScale(page: PageMarks, name: Box, size: number): boolean {
  return page.runs.some((r) => SCALE.test(r.str) && r.box.x < name.x + name.w + size * 4 && r.box.x + r.box.w > name.x - size * 4 && r.cy > name.y - size * 0.5 && r.cy < name.y + name.h + size * 2.6);
}

/**
 * A drawing's title is a marker with a number or letter, and beside it a name set in capitals. With a
 * circle around the number the name may be any size. Without one it has to be larger than the notes.
 */
export function readTitles(page: PageMarks, setBody = Infinity): DetailTitle[] {
  // A sheet with few notes has mostly large type on it, so the set's usual note size is the ceiling.
  const body = Math.min(setBody, bodySize([page]));
  const names = page.runs.filter((r) => looksLikeName(r.str) && r.size >= body * 0.98);
  const out: DetailTitle[] = [];
  for (const m of page.runs) {
    if (!DETAIL_ID.test(m.str) || m.size < body * 0.8) continue;
    const ring = page.circles.find((c) => Math.hypot(m.cx - c.cx, m.cy - c.cy) < c.r * 0.75 && c.r > m.size * 0.55 && c.r < m.size * 3.2);
    if (!ring && m.size < body * 0.98) continue;
    // "NO", "MK": two bare letters are a column heading unless a circle says otherwise.
    if (!ring && /^[A-Z]{2}$/.test(m.str)) continue;
    let best: { run: TextRun; gap: number } | null = null;
    for (const n of names) {
      if (n === m || !sameDirection(m, n)) continue;
      if (n.size < body * (ring ? 1.05 : 1.15)) continue;
      // A small character next to large type is a subscript, not a marker.
      if (!ring && m.size < n.size * 0.85) continue;
      const { along, up } = relative(m, n);
      const reach = Math.max(m.size, n.size, ring ? ring.r : 0);
      // The first line of a name that takes two lines sits a little higher.
      if (Math.abs(up) > reach * 1.9) continue;
      const gap = Math.abs(along) - n.len / 2 - Math.max(m.len / 2, ring?.r ?? 0);
      if (gap < -0.3 * reach || gap > reach * 4) continue;
      if (!best || gap < best.gap) best = { run: n, gap };
    }
    // "N" beside a street name is a north arrow.
    if (!best || m.str === 'N') continue;
    const lines = wholeName(best.run, page.runs);
    const nameBox = lines.map((l) => l.box).reduce(union);
    out.push({ page: page.page, id: m.str, name: lines.map((l) => l.str).join(' '), box: union(m.box, nameBox), nameBox });
  }
  return out;
}
