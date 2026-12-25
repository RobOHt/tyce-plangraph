import type { Box, Circle, DetailTitle, PageMarks, TextRun } from './types';

/** What goes in the top of a marker: "4", "12", "B", "A1", "A-1", "3A". */
export const DETAIL_ID = /^(?:\d{1,2}[A-Z]?|[A-Z]{1,2}|[A-Z]{1,2}-?\d{1,2})$/;

/** Some offices number details after the sheet, "202M" or "A202N". Only taken beside a sheet number that is known. */
export const WIDE_ID = /^(?=.*\d)[A-Z]{0,2}-?\d{1,3}[A-Z]{0,2}$/;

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

/** "East Wall - Laundry". Many offices do not write titles in capitals, but then something else has to show that it is one. */
function looksWritten(s: string): boolean {
  return /^[A-Z\d]/.test(s) && /[a-z]{2}/.test(s) && s.length <= 70 && !/[.:;,]$/.test(s) && !SCALE.test(s);
}

/** All lines of a name, top to bottom: nearly the same type, one line apart, lined up on the left. */
function wholeName(line: TextRun, runs: TextRun[]): TextRun[] {
  const written = !looksLikeName(line.str);
  const starts = (r: TextRun) => relative(line, r).along - r.len / 2 + line.len / 2;
  const next = (from: TextRun, dir: 1 | -1) =>
    runs.find((r) => {
      if (r === from || Math.abs(r.size - line.size) > line.size * 0.16 || SCALE.test(r.str) || !(written ? /[A-Za-z]{2}/.test(r.str) : looksLikeName(r.str, 2))) return false;
      if (!sameDirection(line, r) || Math.abs(starts(r)) > line.size * 0.8) return false;
      const step = relative(from, r).up * dir;
      return step > line.size * 0.7 && step < line.size * 1.6;
    });
  const out = [line];
  for (let r = next(line, 1); r && out.length < 4; r = next(r, 1)) out.unshift(r);
  for (let r = next(line, -1); r && out.length < 4; r = next(r, -1)) out.push(r);
  return out;
}

export const SCALE = /\bscale\b|\b[ée]chelle\b|\bn\.?t\.?s\b|not to scale|\d\s*"\s*=\s*\d|^\s*1\s*:\s*\d+/i;

/** A scale printed just under or beside a name is what sets a title apart from a note. */
export function hasScale(page: PageMarks, name: Box, size: number): boolean {
  return page.runs.some((r) => SCALE.test(r.str) && r.box.x < name.x + name.w + size * 4 && r.box.x + r.box.w > name.x - size * 4 && r.cy > name.y - size * 0.5 && r.cy < name.y + name.h + size * 2.6);
}

/** A scale right under a marker, where the name of a drawing would be. */
export function scaleUnder(page: PageMarks, c: Circle): boolean {
  return page.runs.some((r) => SCALE.test(r.str) && r.cy > c.cy + c.r && r.cy < c.cy + c.r * 2.3 && Math.abs(r.cx - c.cx) < c.r);
}

/** A marker that may belong to a name. */
interface Claim {
  page: number;
  mark: TextRun;
  /** The number is in a circle, or has the sheet's own number under it. */
  ring: boolean;
  /** The number is in a triangle. Some offices do that for elevations, and all of them do it for revisions. */
  triangle: boolean;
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
  const names = page.runs.filter((r) => (looksLikeName(r.str) || looksWritten(r.str)) && r.size >= body * 0.98 && !SCALE.test(r.str));
  const claims: Claim[] = [];
  for (const m of page.runs) {
    if (!WIDE_ID.test(m.str) && !DETAIL_ID.test(m.str)) continue;
    if (m.size < body * 0.8) continue;
    // "N" beside a street name is a north arrow.
    if (m.str === 'N') continue;
    const around = (c: Circle) => Math.hypot(m.cx - c.cx, m.cy - c.cy) < c.r * 0.75 && c.r > m.size * 0.55 && c.r < m.size * 3.2;
    const ring = page.circles.find((c) => !c.corners && !c.open && around(c));
    const triangle = !ring && page.circles.some((c) => c.corners === 3 && around(c));
    // The sheet's own number under it in the circle proves that a marker belongs to a drawing on this sheet.
    const names201 = (s: string) => key(s) === own || (/^\d{3}$/.test(s) && !!own && own.replace(/^[A-Z]+/, '') === s);
    const proven = !!ring && inside(ring, page.runs).some((r) => r !== m && names201(r.str) && relative(m, r).up < 0);
    // The sheet's own number in the title block has the sheet's name beside it. Only when a circle holds it twice
    // is it a drawing, such as drawing A1 on sheet A1.
    if ((key(m.str) === own || !DETAIL_ID.test(m.str)) && !proven) continue;
    // "A08" under a "5" is the sheet and not the drawing, also when the number of this sheet is not known.
    if (ring && isSheet(m.str) && !proven && inside(ring, page.runs).some((r) => r !== m && DETAIL_ID.test(r.str) && sameDirection(m, r) && relative(m, r).up > m.size * 0.5)) continue;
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
    const before = claims.length;
    for (const n of names) {
      if (n === m || !sameDirection(m, n)) continue;
      if (n.size < body * (marked ? 1.05 : 1.15)) continue;
      // A small character next to large type is a subscript, not a marker.
      if (!marked && m.size < n.size * 0.85) continue;
      const { along, up } = relative(m, n);
      const reach = Math.max(m.size, n.size, ring ? ring.r : 0);
      // The first line of a name that takes two lines sits a little higher. A bare number stands level with its name,
      // or the number of one room would take the name of the next.
      if (Math.abs(up) > reach * (marked ? 1.9 : 1)) continue;
      const gap = Math.abs(along) - n.len / 2 - Math.max(m.len / 2, ring?.r ?? 0);
      // Some offices put the marker at the far end of the line under the name.
      if (gap < -0.3 * reach || gap > reach * (proven ? 40 : 4)) continue;
      const lines = wholeName(n, page.runs);
      const scaled = hasScale(page, lines.map((l) => l.box).reduce(union), n.size);
      if ((elsewhere || gap > reach * 4) && !scaled) continue;
      if (!looksLikeName(n.str) && !(ring && n.size >= body * 1.05 && (scaled || proven))) continue;
      claims.push({ page: page.page, mark: m, ring: marked, triangle, lines, gap: gap / reach, before: along < 0, scaled, size: n.size });
    }
    // Some drawings have no name, only a scale under the marker.
    if (ring && proven && claims.length === before && scaleUnder(page, ring)) {
      claims.push({ page: page.page, mark: m, ring: true, triangle, lines: [m], gap: 9, before: false, scaled: true, size: m.size });
    }
  }
  return claims;
}

/** Numbers in a tight column, each with a name beside it, are the key to the symbols on the sheet. */
function inLegend(c: Claim, all: Claim[]): boolean {
  if (c.scaled) return false;
  const steps = all
    .filter((o) => o !== c && o.page === c.page && !o.scaled && sameDirection(o.mark, c.mark) && Math.abs(relative(c.mark, o.mark).along) < c.size)
    .map((o) => Math.abs(relative(c.mark, o.mark).up) / c.size)
    .sort((a, b) => a - b);
  return steps.length >= 2 && steps[0]! < 3.5 && steps[1]! < 7;
}

/** Words at the same spot on most sheets are part of the title block, such as the name of the engineer. */
function titleBlockText(pages: PageMarks[]): (p: PageMarks, r: TextRun, scaled: boolean) => boolean {
  const size = (p: PageMarks) => `${p.width.toFixed(0)}x${p.height.toFixed(0)}`;
  const spot = (p: PageMarks, r: TextRun) => `${size(p)}|${r.str}|${Math.round(r.cx / 8)}|${Math.round(r.cy / 8)}`;
  const sheets = new Map<string, number>(), seen = new Map<string, number>();
  for (const p of pages) {
    sheets.set(size(p), (sheets.get(size(p)) ?? 0) + 1);
    for (const k of new Set(p.runs.filter((r) => r.str.length > 3).map((r) => spot(p, r)))) seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return (p, r, scaled) => {
    const n = seen.get(spot(p, r)) ?? 0, all = sheets.get(size(p))!;
    // Plans of several floors can have the same name at the same spot, but those have a scale.
    return (n >= 4 && n > all * 0.5) || (!scaled && n >= 3 && n > all * 0.2);
  };
}

/** Reads the titles of a whole set, so that the habits of the set can settle the doubtful ones. */
export function readTitles(pages: PageMarks[], ownOf: (page: number) => string | undefined, isSheet: (s: string) => boolean): DetailTitle[] {
  const setBody = bodySize(pages);
  const fixed = titleBlockText(pages);
  // A title block along the right edge is a column of its own, and the sheet's number stands in it.
  const column = new Map(pages.map((p) => {
    const own = ownOf(p.page);
    const at = p.runs.filter((r) => own && r.str.toUpperCase().replace(/[\s-]/g, '') === own && r.cx > p.width * 0.85).sort((a, b) => b.size - a.size)[0];
    return [p.page, at ? at.box.x - p.width * 0.01 : Infinity];
  }));
  const claims = pages.map((p) => claimsOn(p, setBody, ownOf(p.page), isSheet).filter((c) => !c.lines.some((l) => l !== c.mark && (l.box.x > column.get(p.page)! || fixed(p, l, c.scaled)))));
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
  // Where most titles have a scale, a number without a circle or a scale is part of a table. In a triangle it can be
  // a title when it is as large as the others.
  const scaled = kept.filter((c) => c.scaled).map((c) => c.size);
  const usual = median(scaled);
  const sure = (scaled.length >= 10 && scaled.length > kept.length * 0.5 ? kept.filter((c) => c.scaled || c.ring || (c.triangle && c.size > usual * 0.9 && c.mark.size > usual * 0.9)) : kept).filter((c) => !inLegend(c, kept));
  return sure
    .filter((c) => c.scaled || !sure.some((o) => o !== c && o.page === c.page && idKey(o.mark.str) === idKey(c.mark.str) && best(o, c) < 0))
    .map((c) => {
      const nameBox = c.lines.map((l) => l.box).reduce(union);
      return { page: c.page, id: c.mark.str, name: c.lines.filter((l) => l !== c.mark).map((l) => l.str).join(' '), box: union(c.mark.box, nameBox), nameBox, sure: c.ring || c.scaled };
    });
}
