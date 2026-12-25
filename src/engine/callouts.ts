import { DETAIL_ID, idKey, inside, relative, sameDirection, scaleUnder, union, WIDE_ID } from './details';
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
const ID = String.raw`(?:[A-Z]?\d{3}[A-Z]|[A-Z]{2}\d{2}|\d{1,2}[A-Z]?|[A-Z](?:-?\d{1,2})?)`;
const AND = String.raw`\s*(?:,\s*and|,\s*or|,|&|\+|and\/or|and|or|thru|through|to|-|–)\s*`;
/** English and French, because federal drawings in Canada have their notes in both. */
const SHEET = String.raw`(?:sheets?|shts?\.?|dwgs?\.?|drawings?|pages?|dessins?|feuilles?|planches?)`;
const DETAIL = String.raw`(?:details?|d[ée]?tails?|dets?\.?|dtls?\.?|sections?|sects?\.?|coupes?|elevations?|[ée]l[ée]vations?|elevs?\.?)`;

/** "Detail 1, Sheet D5", "Details 1 and 2 on Sheet D4", "Details 1 and 2 on D4". */
const DETAIL_ON_SHEET = new RegExp(String.raw`(?<![\wÀ-ÿ])(${DETAIL})\s+(${ID}(?:${AND}${ID})*)\s*(?:(?:,|on|of|at|in|sur|\/)\s*(?:the\s+|les?\s+|la\s+)?(?:${SHEET}\s*)?|${SHEET}\s*)(${NUM})(?![\w/])`, 'gi');
/** "SEE S-503 SECTIONS 5 & 6", "SEE S-509, DETAILS 5 AND 6". */
const SHEET_THEN_DETAIL = new RegExp(String.raw`(?<![\w/.\-])(${NUM})\s*,?\s*(${DETAIL})\s+(${ID}(?:${AND}${ID})*)(?![\w/"'])`, 'gi');
/** Words that make it plain a reference is meant, even when the sheet is not in the set. */
const CUE = /(?:see|voir|refer to|reference|ref\.?|per|details?|dets?\.?|sections?)\s*$/i;
/** "4/D1", "Details 1 & 2/S-501", and "2/-" for a detail on the same sheet. */
const SLASHED = new RegExp(String.raw`(?<![\w/.\-])()(${ID}(?:${AND}${ID})*)\s?/\s?(${NUM}(?![\w/])|[-–—](?![\w-]))`, 'g');
/** "A-213/5", the other way round. Only for sheets that are in the set, because plain fractions look alike. */
const REVERSED = new RegExp(String.raw`(?<![\w/.\-])(${NUM})\s?/\s?(${ID})(?![\w/"'])`, 'g');
/** "See Sheet S3", "Sheets D1 - D6", "Sheet D3 and/or Sheet D3.1". */
const SHEETS = new RegExp(String.raw`\b${SHEET}\s+(${NUM}(?:${AND}(?:${SHEET}\s+)?${NUM})*)(?![\w/])`, 'gi');
const NUMBERED = new RegExp(String.raw`\b(?:drawings?|sheets?|dwgs?\.?)\s+(\d{3}-\d{1,2})(?![\w/.-])`, 'gi');
/** "SEE A-412", "REFERENCE P-501", "ALSO SEE M-603 AND P-602", without the word sheet. */
const CUED = new RegExp(String.raw`\b(see|voir|refer(?:ence)?(?:\s+to)?|ref\.?|per|on|sur)\s+(${NUM}(?:${AND}${NUM})*)(?![\w/])`, 'gi');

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
        // "305 G/M2" is a weight, and "SHEET A05/A05a" is two sheets.
        const lead = p.text.slice(0, m.index);
        if (re === SLASHED && ((/^[A-Z]$/.test(ids[0]![0]) && /\d\s*$/.test(lead)) || (/\b(?:sheets?|drawings?)\s*$/i.test(lead) && index.looksLikeSheet(ids[0]![0])))) continue;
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
    const sheetOnly = (from: number, name: string) => {
      const to = from + name.length;
      // A sheet that names itself is not a reference to anywhere.
      if (!free(from, to) || sheetKey(name) === own) return;
      used.push([from, to]);
      out.push({ page: page.page, kind: 'sheet', detail: null, sheet: name, printed: lineAt(p, from, to), boxes: boxesFor(p, from, to) });
    };
    const numbers = new RegExp(String.raw`(?<![A-Z\d.])${NUM}(?![\w])`, 'gi');
    for (const m of p.text.matchAll(SHEETS)) {
      const listAt = m.index + m[0].length - m[1]!.length;
      for (const s of m[1]!.matchAll(numbers)) {
        const from = listAt + s.index;
        // "TITLE SHEET" at the end of one line of a list and "A1.0 - PLANS" at the start of the next.
        if (p.parts.some((q) => q.at === from && from > 0) && /^\s+[-–—]\s/.test(p.text.slice(from + s[0].length))) continue;
        // "Sheet S4-ex" for the sheet numbered S4ex.
        const more = /^-?[A-Za-z]{1,3}(?!\w)/.exec(p.text.slice(from + s[0].length))?.[0] ?? '';
        const name = more && index.has(s[0] + more) ? s[0] + more : s[0];
        if (index.looksLikeSheet(name)) sheetOnly(from, name);
      }
    }
    // "Refer to drawing 600-2". Without a letter only the word in front of it tells that it is a sheet.
    for (const m of p.text.matchAll(NUMBERED)) sheetOnly(m.index + m[0].length - m[1]!.length, m[1]!);
    for (const m of p.text.matchAll(CUED)) {
      const listAt = m.index + m[0].length - m[2]!.length;
      // "Per D1" and "on S1" can mean many things, so those need a number that only a sheet would have.
      const loose = /^(?:per|on|sur)$/i.test(m[1]!);
      for (const s of m[2]!.matchAll(numbers)) {
        const plain = /^[A-Z]{1,2}-?(?:\d{3,4}[A-Z]?|\d{1,2}\.\d{1,2})$/.test(s[0]);
        if (index.has(s[0]) ? !loose || plain : !loose && plain && /-/.test(s[0]) && index.looksLikeSheet(s[0])) sheetOnly(listAt + s.index, s[0]);
      }
    }
  }
  return out;
}

/** Splits "S101S303", which is two cells of one marker read as a single run. */
function sheetCells(run: TextRun, index: SheetIndex, own?: string, split = false): TextRun[] {
  if (SHEET_NUMBER.test(run.str) && (index.looksLikeSheet(run.str) || (split && index.isDiscipline(run.str)))) return [run];
  // Some offices leave out the letter: 201 on an A sheet is A-201.
  const letters = own?.match(/^[A-Z]+/)?.[0];
  if (letters && /^\d{3}$/.test(run.str) && index.has(letters + run.str)) return [{ ...run, str: letters + run.str }];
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

  for (const c of [...page.circles].sort((a, b) => a.r - b.r)) {
    // A circle around a marker that was already read, such as the space a wheelchair turns in, is not one itself.
    if (c.corners === 3 || c.r < 6 || c.r > 48 || seen.some((s) => Math.hypot(s.cx - c.cx, s.cy - c.cy) < c.r)) continue;
    const runs = inside(c, page.runs);
    if (runs.length < 1 || runs.length > 6) continue;
    const cells = runs.flatMap((r) => sheetCells(r, index, runs.length === 2 && !c.corners ? own : undefined, runs.length === 2 && c.split));
    if (cells.length === 0 || (c.open && !cells.some((r) => index.has(r.str)))) continue;
    // "D1" over "A3" can be two sheet numbers by the look of them. The sheet is the one below.
    const first = cells.reduce((a, b) => (sameDirection(a, b) && relative(a, b).up < -a.size * 0.3 ? b : a));
    const middle = relative(first, c);
    const row = cells
      .filter((x) => sameDirection(first, x) && Math.abs(relative(first, x).up) < first.size * 0.6)
      .sort((a, b) => relative(first, a).along - relative(first, b).along);
    const around = row.length !== 1 ? [] : c.corners ? besideSquare(c, first, page.runs) : [];
    // The detail's number is in the upper half, on the middle line. Anything else in there is a tag printed over it.
    const wide = runs.length === 2 && !c.corners && (c.split || index.has(first.str));
    const top = turned(c, first, runs, index) ?? runs
      .filter((r) => {
        if (!(DETAIL_ID.test(r.str) || (wide && WIDE_ID.test(r.str))) || row.includes(r) || !sameDirection(first, r)) return false;
        const { along, up } = relative(first, r);
        return up > first.size * 0.6 && up - middle.up > c.r * 0.1 && Math.abs(along - middle.along) < c.r * 0.4;
      })
      .sort((a, b) => Math.abs(relative(first, a).along - middle.along) - Math.abs(relative(first, b).along - middle.along))[0];
    if (!top || around.length > 0) {
      const pointers = c.corners || row.length !== 1 ? around : outside(c, first, page.runs);
      if (pointers.length > 0) seen.push(c);
      for (const id of pointers) {
        out.push({ page: page.page, kind: 'bubble', detail: id.str, sheet: first.str, printed: `${id.str} / ${first.str}`, boxes: [id.box] });
      }
      continue;
    }
    seen.push(c);
    const target = row[row.length - 1]!;
    const isOwn = own !== undefined && sheetKey(target.str) === own;
    const title = titles.find((t) => idKey(t.id) === idKey(top.str) && touches(t.box, top.box));
    // A marker beside a drawing's name is that drawing's title when it names its own sheet.
    if (title && isOwn) continue;
    // So is one with nothing but a scale under it.
    if (isOwn && scaleUnder(page, c)) continue;
    // When it names another sheet, that is where the detail is called from, so it is a link back.
    if (title) {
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

/**
 * A marker that is turned past the vertical keeps its letters readable, so the detail ends up under the sheet. Some
 * offices always print it that way. It has to be plain which of the two is the sheet.
 */
function turned(c: Circle, sheet: TextRun, runs: TextRun[], index: SheetIndex): TextRun | undefined {
  const other = runs.find((r) => r !== sheet);
  if (runs.length !== 2 || c.corners || !other || !DETAIL_ID.test(other.str) || !sameDirection(sheet, other) || !(index.has(sheet.str) || !index.looksLikeSheet(other.str))) return undefined;
  const middle = relative(sheet, c), { along, up } = relative(sheet, other);
  return middle.up < 0 && up < middle.up - c.r * 0.1 && Math.abs(along - middle.along) < c.r * 0.4 ? other : undefined;
}

/** Elevation marks print the sheet inside the circle and a detail number at each pointer around it. */
function outside(c: Circle, sheet: TextRun, runs: TextRun[]): TextRun[] {
  return runs.filter((r) => {
    if (!DETAIL_ID.test(r.str) || !sameDirection(sheet, r) || r.size < sheet.size * 0.8 || r.size > sheet.size * 2) return false;
    const { along, up } = relative(sheet, { cx: r.cx, cy: r.cy });
    const middle = relative(sheet, c);
    const dx = Math.abs(along - middle.along), dy = Math.abs(up - middle.up);
    const far = Math.max(dx - r.len / 2, dy - r.size / 2);
    if (far < c.r * 0.95 || far > c.r * 2.1 || Math.min(dx, dy) > c.r * 0.45) return false;
    // The number sits at the tip of a solid pointer. A wall or room tag nearby has none.
    const at = Math.atan2(r.cy - c.cy, r.cx - c.cx);
    return (c.pointers ?? []).some((p) => Math.abs(Math.atan2(Math.sin(p - at), Math.cos(p - at))) < 0.6);
  });
}

/** Other offices print the sheet in a square, with a number in a triangle on each side that is drawn. */
function besideSquare(c: Circle, sheet: TextRun, runs: TextRun[]): TextRun[] {
  if (Math.hypot(sheet.cx - c.cx, sheet.cy - c.cy) > c.r * 0.35) return [];
  return runs.filter((r) => {
    if (!DETAIL_ID.test(r.str) || Math.abs(r.size - sheet.size) > sheet.size * 0.3) return false;
    const dx = r.cx - c.cx, dy = r.cy - c.cy, far = Math.hypot(dx, dy) / c.r, at = Math.atan2(dy, dx);
    // With solid triangles the number stands outside, at the tip, and does not always turn with the square.
    if (far > 1.2 && far < 2.1 && c.pointers?.some((p) => Math.abs(Math.atan2(Math.sin(p - at), Math.cos(p - at))) < 0.3)) return true;
    const quarter = (at - c.facing!) / (Math.PI / 2);
    return sameDirection(sheet, r) && far > 0.85 && far < 1.5 && Math.abs(quarter - Math.round(quarter)) < 0.17;
  });
}

function touches(a: Box, b: Box): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}
