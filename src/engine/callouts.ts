import { DETAIL_ID, hasScale, inside, relative, sameDirection, union } from './details';
import { boxesFor, lineAt, readPassages } from './passages';
import { SHEET_NUMBER, SHEET_PATTERN, SheetIndex, sheetKey, shapeOf } from './sheets';
import { sliceRun } from './text';
import type { Box, CalloutKind, Circle, DetailTitle, PageMarks, TextRun } from './types';

export interface RawCallout {
  page: number;
  kind: CalloutKind;
  detail: string | null;
  sheet: string;
  printed: string;
  boxes: Box[];
  /** The word used, when one was: "Section L of Sheet S1" may mean a section of the notes. */
  word?: string;
}

const NUM = SHEET_PATTERN;
const ID = String.raw`(?:\d{1,2}[A-Z]?|[A-Z]\d{0,2})`;
const AND = String.raw`\s*(?:,\s*and|,\s*or|,|&|\+|and\/or|and|or|thru|through|to|-|–)\s*`;
const SHEET = String.raw`(?:sheets?|shts?\.?|dwgs?\.?|drawings?)`;
const DETAIL = String.raw`(?:details?|dets?\.?|dtls?\.?|sections?|sects?\.?|elevations?|elevs?\.?)`;

/** "Detail 1, Sheet D5", "Details 1 and 2 on Sheet D4", "Details 1 and 2 on D4". */
const DETAIL_ON_SHEET = new RegExp(String.raw`\b(${DETAIL})\s+(${ID}(?:${AND}${ID})*)\s*(?:(?:,|on|of|at|in|\/)\s*(?:the\s+)?(?:${SHEET}\s*)?|${SHEET}\s*)(${NUM})(?![\w/])`, 'gi');
/** "SEE S-503 SECTIONS 5 & 6", "SEE S-509, DETAILS 5 AND 6". */
const SHEET_THEN_DETAIL = new RegExp(String.raw`(?<![\w/.\-])(${NUM})\s*,?\s*(${DETAIL})\s+(${ID}(?:${AND}${ID})*)(?![\w/"'])`, 'gi');
/** Words that make it plain a reference is meant, even when the sheet is not in the set. */
const CUE = /(?:see|refer to|reference|ref\.?|per|details?|dets?\.?|sections?)\s*$/i;
/** "4/D1", "Details 1 & 2/S-501", and "2/-" for a detail on the same sheet. */
const SLASHED = new RegExp(String.raw`(?<![\w/.\-])()(${ID}(?:${AND}${ID})*)\s?/\s?(${NUM}(?![\w/])|[-–—](?![\w-]))`, 'g');
/** "A-213/5", the other way round. Only for sheets that are in the set, because plain fractions look alike. */
const REVERSED = new RegExp(String.raw`(?<![\w/.\-])(${NUM})\s?/\s?(${ID})(?![\w/"'])`, 'g');
/** "See Sheet S3", "Sheets D1 - D6", "Sheet D3 and/or Sheet D3.1". */
const SHEETS = new RegExp(String.raw`\b${SHEET}\s+(${NUM}(?:${AND}(?:${SHEET}\s+)?${NUM})*)(?![\w/])`, 'gi');

/** Written references inside notes. */
export function readWritten(page: PageMarks, index: SheetIndex): RawCallout[] {
  const own = index.keyOfPage(page.page);
  const out: RawCallout[] = [];
  for (const p of readPassages(page.runs)) {
    const used: [number, number][] = [];
    const free = (from: number, to: number) => used.every(([a, b]) => to <= a || from >= b);
    for (const re of [DETAIL_ON_SHEET, SLASHED]) {
      for (const m of p.text.matchAll(re)) {
        const end = m.index + m[0].length;
        const here = /^[-–—]$/.test(m[3]!);
        if (!free(m.index, end)) continue;
        const meant = () => index.sharesLetters(m[3]!) && (m[1] !== '' || CUE.test(p.text.slice(0, m.index)));
        if (here ? own === undefined : !index.looksLikeSheet(m[3]!) && !meant()) continue;
        const ids = [...m[2]!.matchAll(new RegExp(String.raw`(?<![A-Za-z\d])${ID}(?![A-Za-z\d])`, 'gi'))];
        if (ids.length === 0) continue;
        // "C2/C3" and "W1/W2" are two types of the same thing, not a detail on a sheet.
        if (re === SLASHED && !here && index.pageOf(m[3]!) === undefined && shapeOf(ids[0]![0].toUpperCase()) === shapeOf(sheetKey(m[3]!))) continue;
        used.push([m.index, end]);
        const listAt = p.text.indexOf(m[2]!, m.index + m[1]!.length);
        ids.forEach((id, k) => {
          const from = listAt + id.index;
          const to = k === ids.length - 1 ? end : from + id[0].length;
          out.push({
            page: page.page,
            kind: 'text',
            detail: id[0].toUpperCase(),
            sheet: here ? own! : m[3]!,
            printed: lineAt(p, m.index, end),
            boxes: boxesFor(p, from, to),
            word: m[1]!.toLowerCase(),
          });
        });
      }
    }
    for (const m of p.text.matchAll(SHEET_THEN_DETAIL)) {
      const end = m.index + m[0].length;
      if (!free(m.index, end) || !index.looksLikeSheet(m[1]!)) continue;
      used.push([m.index, end]);
      const listAt = end - m[3]!.length;
      const ids = [...m[3]!.matchAll(new RegExp(String.raw`(?<![A-Za-z\d])${ID}(?![A-Za-z\d])`, 'gi'))];
      ids.forEach((id, k) => {
        const from = k === 0 ? m.index : listAt + id.index;
        const to = listAt + id.index + id[0].length;
        out.push({ page: page.page, kind: 'text', detail: id[0].toUpperCase(), sheet: m[1]!, printed: lineAt(p, m.index, end), boxes: boxesFor(p, from, to), word: m[2]!.toLowerCase() });
      });
    }
    for (const m of p.text.matchAll(REVERSED)) {
      const end = m.index + m[0].length;
      if (!free(m.index, end) || index.pageOf(m[1]!) === undefined || shapeOf(m[2]!) === shapeOf(sheetKey(m[1]!))) continue;
      used.push([m.index, end]);
      out.push({ page: page.page, kind: 'text', detail: m[2]!, sheet: m[1]!, printed: lineAt(p, m.index, end), boxes: boxesFor(p, m.index, end) });
    }
    for (const m of p.text.matchAll(SHEETS)) {
      const listAt = m.index + m[0].length - m[1]!.length;
      for (const s of m[1]!.matchAll(new RegExp(String.raw`(?<![A-Z\d.])${NUM}(?![\w])`, 'gi'))) {
        const from = listAt + s.index;
        const to = from + s[0].length;
        if (!free(from, to) || !index.looksLikeSheet(s[0])) continue;
        // A sheet that names itself is not a reference to anywhere.
        if (sheetKey(s[0]) === own) continue;
        used.push([from, to]);
        out.push({ page: page.page, kind: 'sheet', detail: null, sheet: s[0], printed: lineAt(p, from, to), boxes: boxesFor(p, from, to) });
      }
    }
  }
  return out;
}

/** Splits "S101S303", which is two cells of one marker read as a single run. */
function sheetCells(run: TextRun, index: SheetIndex): TextRun[] {
  if (SHEET_NUMBER.test(run.str) && index.looksLikeSheet(run.str)) return [run];
  for (let i = 2; i < run.str.length - 1; i++) {
    const a = run.str.slice(0, i).trim();
    const b = run.str.slice(i).trim();
    if (SHEET_NUMBER.test(a) && SHEET_NUMBER.test(b) && index.pageOf(a) !== undefined && index.looksLikeSheet(b)) {
      return [sliceRun(run, 0, i), sliceRun(run, i, run.str.length)];
    }
  }
  return [];
}

/**
 * Markers: a circle with a detail number or letter above a sheet number. Some sets print two sheet
 * numbers side by side, the sheet the cut is on and then the sheet it is drawn on.
 */
export function readBubbles(page: PageMarks, index: SheetIndex, titles: DetailTitle[]): RawCallout[] {
  const own = index.keyOfPage(page.page);
  const out: RawCallout[] = [];
  const seen: { cx: number; cy: number }[] = [];

  for (const c of page.circles) {
    if (c.r < 6 || c.r > 48 || seen.some((s) => Math.hypot(s.cx - c.cx, s.cy - c.cy) < 3)) continue;
    const runs = inside(c, page.runs);
    if (runs.length < 1 || runs.length > 6) continue;
    const cells = runs.flatMap((r) => sheetCells(r, index));
    if (cells.length === 0) continue;
    const first = cells[0]!;
    if (runs.length === 1 && cells.length === 1) {
      const pointers = outside(c, first, page.runs);
      if (pointers.length > 0) seen.push(c);
      for (const id of pointers) {
        out.push({ page: page.page, kind: 'bubble', detail: id.str, sheet: first.str, printed: `${id.str} / ${first.str}`, boxes: [id.box] });
      }
      continue;
    }
    const row = cells
      .filter((x, i) => !cells.slice(i + 1).some((y) => Math.abs(relative(x, y).along) < x.len * 0.4 && Math.abs(relative(x, y).up) < x.size * 0.5))
      .filter((x) => sameDirection(first, x) && Math.abs(relative(first, x).up) < first.size * 0.6)
      .sort((a, b) => relative(first, a).along - relative(first, b).along);
    // When two are printed in the same place the later one covers the earlier, so it is the one to read.
    const top = runs
      .filter((r) => DETAIL_ID.test(r.str) && sameDirection(first, r) && relative(first, r).up > first.size * 0.6)
      .reduce<TextRun | undefined>((best, r) => (!best || r.size >= best.size * 0.98 ? r : best), undefined);
    if (!top) continue;
    seen.push(c);
    const target = row[row.length - 1]!;
    const isOwn = own !== undefined && sheetKey(target.str) === own;
    const title = titles.find((t) => t.id === top.str && touches(t.box, top.box));
    // A marker beside a drawing's name is that drawing's title when it names its own sheet.
    if (title && isOwn) continue;
    // With a scale under the name it is a title too, and the sheet it names is where the detail is called from.
    if (title && hasScale(page, title.nameBox, top.size)) {
      out.push({ page: page.page, kind: 'sheet', detail: null, sheet: target.str, printed: `${top.str} ${title.name}, called from ${target.str}`, boxes: [target.box] });
      continue;
    }
    out.push({
      page: page.page,
      kind: 'bubble',
      detail: top.str,
      sheet: target.str,
      printed: `${top.str} / ${row.map((x) => x.str).join(' | ')}`,
      boxes: [row.reduce((b, x) => union(b, x.box), top.box)],
    });
  }
  return out;
}

/** Elevation marks print the sheet inside the circle and a detail number at each pointer around it. */
function outside(c: Circle, sheet: TextRun, runs: TextRun[]): TextRun[] {
  return runs.filter((r) => {
    if (!DETAIL_ID.test(r.str) || !sameDirection(sheet, r) || r.size < sheet.size * 0.8 || r.size > sheet.size * 2) return false;
    const { along, up } = relative(sheet, { cx: r.cx, cy: r.cy });
    const middle = relative(sheet, c);
    const dx = Math.abs(along - middle.along), dy = Math.abs(up - middle.up);
    const far = Math.max(dx - r.len / 2, dy - r.size / 2);
    if (far < c.r * 0.95 || far > c.r * 1.9 || Math.min(dx, dy) > c.r * 0.45) return false;
    // The number sits at the tip of a solid pointer. A wall or room tag nearby has none.
    const at = Math.atan2(r.cy - c.cy, r.cx - c.cx);
    return (c.pointers ?? []).some((p) => Math.abs(Math.atan2(Math.sin(p - at), Math.cos(p - at))) < 0.6);
  });
}

function touches(a: Box, b: Box): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}
