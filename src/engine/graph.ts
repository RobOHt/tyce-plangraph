import { readBubbles, readWritten, type RawCallout } from './callouts';
import { bodySize, DETAIL_ID, idKey, inside, readTitles, relative } from './details';
import { drawingSheets, readSheetList, readSheets, SHEET_NUMBER, SheetIndex, sheetKey, withoutZones } from './sheets';
import { withoutCovered } from './text';
import type { Box, Callout, DetailTitle, PageMarks, PlanGraph, Sheet } from './types';

const titlesOf = (pages: PageMarks[], index: SheetIndex) =>
  readTitles(pages, (n) => index.keyOfPage(n), (s) => SHEET_NUMBER.test(s) && index.looksLikeSheet(s));

export function buildGraph(raw: PageMarks[]): PlanGraph {
  // Zone letters go first, or one printed over a marker would count as its replacement.
  const pages = withoutZones(raw).map((p) => ({ ...p, runs: withoutCovered(p.runs) }));
  let sheets = readSheets(pages);
  let index = new SheetIndex(sheets);
  let titles = titlesOf(pages, index);
  const more = numbersFromTitles(pages, sheets, titles, index);
  if (more.size > 0) {
    sheets = sheets.map((s) => (more.has(s.page) ? { ...s, number: more.get(s.page)! } : s));
    index = new SheetIndex(sheets);
    titles = titlesOf(pages, index);
  }
  const body = bodySize(pages);
  const titlesByPage = new Map<number, DetailTitle[]>();
  for (const t of titles) titlesByPage.set(t.page, [...(titlesByPage.get(t.page) ?? []), t]);
  const pageByNumber = new Map(pages.map((p) => [p.page, p]));

  const found: RawCallout[] = pages.flatMap((p) => [
    ...readBubbles(p, index, titlesByPage.get(p.page) ?? []),
    ...readWritten(p, index),
  ]);

  const callouts: Callout[] = found.map(({ word, ...c }, i) => {
    const page = index.pageOf(c.sheet);
    const base = { ...c, id: `c${i}` };
    if (page === undefined) return { ...base, status: 'no-sheet', target: null };
    if (c.detail === null) return { ...base, status: 'found', target: { page, box: null, name: '' } };
    const id = idKey(c.detail);
    const there = titlesByPage.get(page) ?? [];
    // "Detail 1" also stands for a pair drawn as 1A and 1B.
    const title = there.find((t) => idKey(t.id) === id) ?? there.find((t) => sameAfterSheet(id, idKey(t.id), sheetKey(c.sheet))) ?? (/^\d+$/.test(id) ? there.find((t) => new RegExp(`^${id}[A-Z]$`, 'i').test(t.id)) : undefined);
    if (title) return { ...base, status: 'found', target: { page, box: title.box, name: title.name } };
    const note = word?.startsWith('sect') ? noteSection(pageByNumber.get(page)!, id) : null;
    if (note) return { ...base, status: 'found', target: { page, box: note.box, name: note.name } };
    return { ...base, status: 'no-detail', target: { page, box: null, name: '' } };
  });
  const real = callouts.filter((c) => c.kind !== 'bubble' || c.status === 'found' || !isSample(pageByNumber.get(c.page)!, c.boxes[0]!, body));

  sheets = sheets.map((s) => { const blank = pageByNumber.get(s.page)!.blank ?? 0; return blank ? { ...s, blank } : s; });
  const drawings = drawingSheets(sheets);
  const named = new Set(real.map((c) => sheetKey(c.sheet)));
  const missing = new Set(real.filter((c) => c.status === 'no-sheet').map((c) => sheetKey(c.sheet)));
  const list = readSheetList(pages, index);
  return {
    unread: drawings.filter((s) => !s.number).length,
    silent: drawings.filter((s) => { const p = pageByNumber.get(s.page)!; return p.runs.length < 12 && (p.paths ?? 0) > 1500; }).length,
    blank: pages.reduce((n, p) => n + (p.blank ?? 0), 0),
    part: missing.size > 0 && (drawings.length === 1 || (missing.size >= 4 && missing.size > named.size * 0.25)),
    listed: [...missing].filter((k) => list.has(k)),
    sheets,
    titles,
    callouts: real,
  };
}

/**
 * Some title blocks are drawn as lines, so the sheet's number cannot be read there. In many sets every title
 * repeats it, though: detail 2 on A3.1 is marked 2 over A3.1. That is used when the sheets that can be read
 * show it is the habit of the set, and when all titles on the sheet agree.
 */
function numbersFromTitles(pages: PageMarks[], sheets: Sheet[], titles: DetailTitle[], index: SheetIndex): Map<number, string> {
  const out = new Map<number, string>();
  const cells = new Map<number, string[]>();
  for (const p of pages) {
    for (const t of titles) {
      if (t.page !== p.page) continue;
      for (const c of p.circles) {
        if (c.cx < t.box.x - c.r || c.cx > t.box.x + t.box.w + c.r || c.cy < t.box.y - c.r || c.cy > t.box.y + t.box.h + c.r) continue;
        const runs = inside(c, p.runs);
        const top = runs.find((r) => DETAIL_ID.test(r.str) && idKey(r.str) === idKey(t.id));
        const low = runs.find((r) => r !== top && SHEET_NUMBER.test(r.str) && top && relative(top, r).up < 0);
        if (low) {
          cells.set(p.page, [...(cells.get(p.page) ?? []), low.str]);
          break;
        }
      }
    }
  }
  let same = 0, other = 0;
  for (const [page, list] of cells) {
    const own = index.keyOfPage(page);
    if (own) for (const s of list) { if (sheetKey(s) === own) same++; else other++; }
  }
  if (same < 2 || other > same * 0.25) return out;
  for (const s of drawingSheets(sheets)) {
    const list = cells.get(s.page);
    if (s.number || !list?.length || new Set(list.map(sheetKey)).size !== 1) continue;
    if (!index.has(list[0]!) && ![...out.values()].some((v) => sheetKey(v) === sheetKey(list[0]!))) out.set(s.page, list[0]!);
  }
  return out;
}

/** "Section L of Sheet S1" can also mean the part of the notes that starts with "L." */
function noteSection(page: PageMarks, id: string): { box: Box; name: string } | null {
  // A letter in a circle is a grid line.
  const free = (r: { cx: number; cy: number }) => !page.circles.some((c) => Math.hypot(c.cx - r.cx, c.cy - r.cy) < c.r * 0.5);
  const run = page.runs.find((r) => free(r) && (new RegExp(`^(?:section\\s+)?${id}\\s*[.):-]\\s*\\S*`, 'i').test(r.str) || (r.str === id && /^[A-Z]$/.test(id) && r.size > 0 && hasHeadingBeside(page, r.cx, r.cy, r.size))));
  return run ? { box: run.box, name: run.str } : null;
}

function hasHeadingBeside(page: PageMarks, cx: number, cy: number, size: number): boolean {
  return page.runs.some((r) => Math.abs(r.cy - cy) < size * 0.5 && r.box.x > cx && r.box.x - cx < size * 6 && r.str.length > 5);
}

/** "Detail A202N on sheet A202" is the one that is marked 202N, or just N, on that sheet. */
function sameAfterSheet(id: string, there: string, sheet: string): boolean {
  const digits = sheet.replace(/^[A-Z]+/, '');
  const bare = (s: string) => (s.startsWith(sheet) ? s.slice(sheet.length) : s.startsWith(digits) && digits.length > 2 ? s.slice(digits.length) : s);
  return bare(id) !== '' && bare(id) === bare(there);
}

/**
 * The key to the symbols shows sample markers such as 1 over A101. They are not meant to lead anywhere. They stand
 * in the column under its heading, or anywhere on a sheet that is itself called "Symbols".
 */
function isSample(p: PageMarks, box: Box, body: number): boolean {
  return p.runs.some((r) => {
    if (!/\bsymbols?\b/i.test(r.str) || r.size <= body * 1.15) return false;
    if (r.cx > p.width * 0.85 && r.cy > p.height * 0.7) return true;
    const dx = box.x - r.box.x, dy = box.y - r.cy;
    return dx > -p.width * 0.12 && dx < p.width * 0.15 && dy > 0 && dy < p.height * 0.65;
  });
}
