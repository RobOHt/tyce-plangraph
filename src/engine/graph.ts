import { readBubbles, readWritten, type RawCallout } from './callouts';
import { bodySize, readTitles } from './details';
import { readSheets, SheetIndex } from './sheets';
import type { Box, Callout, DetailTitle, PageMarks, PlanGraph, Sheet } from './types';

export function buildGraph(pages: PageMarks[]): PlanGraph {
  const sheets = readSheets(pages);
  const index = new SheetIndex(sheets);
  const body = bodySize(pages);
  const titles = pages.flatMap((p) => readTitles(p, body));
  const titlesByPage = new Map<number, DetailTitle[]>();
  for (const t of titles) titlesByPage.set(t.page, [...(titlesByPage.get(t.page) ?? []), t]);
  const pageByNumber = new Map(pages.map((p) => [p.page, p]));

  const raw: RawCallout[] = pages.flatMap((p) => [
    ...readBubbles(p, index, titlesByPage.get(p.page) ?? []),
    ...readWritten(p, index),
  ]);

  const callouts: Callout[] = raw.map(({ word, ...c }, i) => {
    const page = index.pageOf(c.sheet);
    const base = { ...c, id: `c${i}` };
    if (page === undefined) return { ...base, status: 'no-sheet', target: null };
    if (c.detail === null) return { ...base, status: 'found', target: { page, box: null, name: '' } };
    const id = c.detail.toUpperCase();
    const there = titlesByPage.get(page) ?? [];
    // "Detail 1" also stands for a pair drawn as 1A and 1B.
    const title = there.find((t) => t.id.toUpperCase() === id) ?? (/^\d+$/.test(id) ? there.find((t) => new RegExp(`^${id}[A-Z]$`, 'i').test(t.id)) : undefined);
    if (title) return { ...base, status: 'found', target: { page, box: title.box, name: title.name } };
    const note = word?.startsWith('sect') ? noteSection(pageByNumber.get(page)!, id) : null;
    if (note) return { ...base, status: 'found', target: { page, box: note.box, name: note.name } };
    return { ...base, status: 'no-detail', target: { page, box: null, name: '' } };
  });
  // The key to the symbols shows sample markers such as 1 over A101. They are not meant to lead anywhere.
  const keys = new Set(pages.filter((p) => p.runs.some((r) => /\bsymbols?\b/i.test(r.str) && r.size > body * 1.15)).map((p) => p.page));
  const real = callouts.filter((c) => !(c.kind === 'bubble' && c.status !== 'found' && keys.has(c.page)));
  return { unread: unreadDrawings(sheets), sheets, titles, callouts: real };
}

/** Looks only at pages as large as the drawings, so a report wrapped around the set does not count. */
function unreadDrawings(sheets: Sheet[]): number {
  const largest = Math.max(0, ...sheets.map((s) => s.width * s.height));
  return sheets.filter((s) => s.width * s.height > largest * 0.85 && !s.number).length;
}

/** "Section L of Sheet S1" can also mean the part of the notes that starts with "L." */
function noteSection(page: PageMarks, id: string): { box: Box; name: string } | null {
  const run = page.runs.find((r) => new RegExp(`^(?:section\\s+)?${id}\\s*[.):-]\\s*\\S*`, 'i').test(r.str) || (r.str === id && /^[A-Z]$/.test(id) && r.size > 0 && hasHeadingBeside(page, r.cx, r.cy, r.size)));
  return run ? { box: run.box, name: run.str } : null;
}

function hasHeadingBeside(page: PageMarks, cx: number, cy: number, size: number): boolean {
  return page.runs.some((r) => Math.abs(r.cy - cy) < size * 0.5 && r.box.x > cx && r.box.x - cx < size * 6 && r.str.length > 5);
}
