import type { Box, Circle, DetailTitle, PageMarks, TextRun } from './types';

/** What goes in the top of a marker: "4", "12", "B", "A1", "A-1", "3A". */
export const DETAIL_ID = /^(?:\d{1,2}[A-Z]?|[A-Z]{1,2}|[A-Z]{1,2}-?\d{1,2})$/;

/** "A-1" in one place and "A1" in another are the same detail. */
export function idKey(id: string): string {
  return id.toUpperCase().replace('-', '');
}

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

function looksLikeName(s: string, least = 4): boolean {
  const letters = s.replace(/[^A-Za-z]/g, '');
  if (letters.length < least) return false;
  return letters.replace(/[^A-Z]/g, '').length / letters.length > 0.7;
}

/** All lines of a name, top to bottom: nearly the same type, one line apart, lined up on the left. */
function wholeName(line: TextRun, runs: TextRun[]): TextRun[] {
  const starts = (r: TextRun) => relative(line, r).along - r.len / 2 + line.len / 2;
  const next = (from: TextRun, dir: 1 | -1) =>
    runs.find((r) => {
      if (r === from || Math.abs(r.size - line.size) > line.size * 0.16 || SCALE.test(r.str) || !looksLikeName(r.str, 2)) return false;
      if (!sameDirection(line, r) || Math.abs(starts(r)) > line.size * 0.8) return false;
      const step = relative(from, r).up * dir;
      return step > line.size * 0.7 && step < line.size * 1.6;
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

/** A marker that may belong to a name. */
interface Claim {
  page: number;
  mark: TextRun;
  /** The number is in a circle, or has the sheet's own number under it. */
  ring: boolean;
  lines: TextRun[];
  gap: number;
  /** True when the name is printed to the left of the marker. */
  before: boolean;
  scaled: boolean;
  size: number;
}

/**
 * A drawing's title is a marker with a number or letter, and beside it a name set in capitals. With a
 * circle around the number the name may be any size. Without one it has to be larger than the notes.
 * `own` is the number of the sheet itself, and `isSheet` tells whether a text is a sheet number.
 */
function claimsOn(page: PageMarks, setBody: number, own: string | undefined, isSheet: (s: string) => boolean): Claim[] {
  // A sheet with few notes has mostly large type on it, so the set's usual note size is the ceiling.
  const body = Math.min(setBody, bodySize([page]));
  const key = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
  const names = page.runs.filter((r) => looksLikeName(r.str) && r.size >= body * 0.98 && !SCALE.test(r.str));
  const claims: Claim[] = [];
  for (const m of page.runs) {
    if (!DETAIL_ID.test(m.str) || m.size < body * 0.8) continue;
    // The sheet's own number in the title block has the sheet's name beside it. "N" beside a street name is a north arrow.
    if (key(m.str) === own || m.str === 'N') continue;
    const ring = page.circles.find((c) => !c.square && Math.hypot(m.cx - c.cx, m.cy - c.cy) < c.r * 0.75 && c.r > m.size * 0.55 && c.r < m.size * 3.2);
    // Some sets print the marker as a box: the detail's number, and the sheet's own number right under it.
    const boxed = !ring && own !== undefined && page.runs.some((r) => {
      if (key(r.str) !== own || !sameDirection(m, r)) return false;
      const { along, up } = relative(m, r);
      return -up > m.size * 0.6 && -up < m.size * 1.9 && Math.abs(along) < m.size * 0.8;
    });
    const marked = !!ring || boxed;
    if (!marked && m.size < body * 0.98) continue;
    // "NO", "MK": two bare letters are a column heading unless a circle says otherwise.
    if (!marked && /^[A-Z]{2}$/.test(m.str)) continue;
    // A marker that names another sheet is a reference to that sheet, unless a scale shows it is a title.
    const elsewhere = ring && page.runs.some((r) => r !== m && isSheet(r.str) && key(r.str) !== own && Math.hypot(r.cx - ring.cx, r.cy - ring.cy) < ring.r);
    for (const n of names) {
      if (n === m || !sameDirection(m, n)) continue;
      if (n.size < body * (marked ? 1.05 : 1.15)) continue;
      // A small character next to large type is a subscript, not a marker.
      if (!marked && m.size < n.size * 0.85) continue;
      const { along, up } = relative(m, n);
      const reach = Math.max(m.size, n.size, ring ? ring.r : 0);
      // The first line of a name that takes two lines sits a little higher.
      if (Math.abs(up) > reach * 1.9) continue;
      const gap = Math.abs(along) - n.len / 2 - Math.max(m.len / 2, ring?.r ?? 0);
      if (gap < -0.3 * reach || gap > reach * 4) continue;
      const lines = wholeName(n, page.runs);
      const scaled = hasScale(page, lines.map((l) => l.box).reduce(union), n.size);
      if (elsewhere && !scaled) continue;
      claims.push({ page: page.page, mark: m, ring: marked, lines, gap: gap / reach, before: along < 0, scaled, size: n.size });
    }
  }
  return claims;
}

/** Reads the titles of a whole set, so that the habits of the set can settle the doubtful ones. */
export function readTitles(pages: PageMarks[], ownOf: (page: number) => string | undefined, isSheet: (s: string) => boolean): DetailTitle[] {
  const setBody = bodySize(pages);
  const claims = pages.map((p) => claimsOn(p, setBody, ownOf(p.page), isSheet));
  // Some offices print the marker before the name and some after it, and a set keeps to one of the two.
  const clear = claims.flat().filter((c) => c.ring && c.scaled);
  const all = clear.length >= 5 ? clear : claims.flat().filter((c) => c.ring);
  const before = all.filter((c) => c.before).length > all.length * 0.65;
  const cost = (c: Claim) => c.gap + (c.before === before ? 0 : 3);
  const best = (a: Claim, b: Claim) => Number(b.scaled) - Number(a.scaled) || Number(b.ring) - Number(a.ring) || cost(a) - cost(b);

  const kept: Claim[] = [];
  for (const on of claims) {
    // A name belongs to one marker and a marker to one name. The surest pairs choose first.
    const used = new Set<TextRun>();
    for (const c of on.sort(best)) {
      if (used.has(c.mark) || c.lines.some((l) => used.has(l))) continue;
      used.add(c.mark);
      for (const l of c.lines) used.add(l);
      kept.push(c);
    }
  }
  // Where most titles have a scale, a number without a circle or a scale is part of a table.
  const scaled = kept.filter((c) => c.scaled).length;
  const sure = scaled >= 10 && scaled > kept.length * 0.5 ? kept.filter((c) => c.scaled || c.ring) : kept;
  return sure
    .filter((c) => c.scaled || !sure.some((o) => o !== c && o.page === c.page && idKey(o.mark.str) === idKey(c.mark.str) && best(o, c) < 0))
    .map((c) => {
      const nameBox = c.lines.map((l) => l.box).reduce(union);
      return { page: c.page, id: c.mark.str, name: c.lines.map((l) => l.str).join(' '), box: union(c.mark.box, nameBox), nameBox };
    });
}
