import { readBubbles, readWritten, type RawCallout } from './callouts';
import { bodySize, readTitles } from './details';
import { readSheets, SheetIndex } from './sheets';
import type { Box, Callout, DetailTitle, PageMarks, PlanGraph } from './types';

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
    const title = (titlesByPage.get(page) ?? []).find((t) => t.id.toUpperCase() === id);
    if (title) return { ...base, status: 'found', target: { page, box: title.box, name: title.name } };
    const note = word?.startsWith('sect') ? noteSection(pageByNumber.get(page)!, id) : null;
    if (note) return { ...base, status: 'found', target: { page, box: note.box, name: note.name } };
    return { ...base, status: 'no-detail', target: { page, box: null, name: '' } };
  });
  return { sheets, titles, callouts };
}

/** "Section L of Sheet S1" can also mean the part of the notes that starts with "L." */
function noteSection(page: PageMarks, id: string): { box: Box; name: string } | null {
  const run = page.runs.find((r) => new RegExp(`^(?:section\\s+)?${id}\\s*[.):-]\\s*\\S*`, 'i').test(r.str) || (r.str === id && /^[A-Z]$/.test(id) && r.size > 0 && hasHeadingBeside(page, r.cx, r.cy, r.size)));
  return run ? { box: run.box, name: run.str } : null;
}

function hasHeadingBeside(page: PageMarks, cx: number, cy: number, size: number): boolean {
  return page.runs.some((r) => Math.abs(r.cy - cy) < size * 0.5 && r.box.x > cx && r.box.x - cx < size * 6 && r.str.length > 5);
}
