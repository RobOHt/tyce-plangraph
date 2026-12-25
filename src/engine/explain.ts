import { sheetKey } from './sheets';
import type { Callout, PlanGraph } from './types';

export function join(words: string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

export function sheetName(graph: PlanGraph, page: number): string {
  return graph.sheets.find((s) => s.page === page)?.number ?? `page ${page}`;
}

const byId = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

export type Verdict = 'found' | 'dead' | 'unsure';

/**
 * Calling a reference dead is a claim about somebody's drawings, so it needs two things. A sheet is only missing
 * when every drawing in the file has a number that could be read, the file is not part of a larger set, and the
 * set's own list of sheets does not name it. A detail is only missing when others could be read on its sheet for
 * certain, and when there is no marker on that sheet that cannot be read.
 */
export function verdict(graph: PlanGraph, c: Callout): Verdict {
  if (c.status === 'found') return 'found';
  if (c.status === 'no-sheet') return graph.unread > 0 || graph.part || graph.listed.includes(sheetKey(c.sheet)) ? 'unsure' : 'dead';
  return graph.titles.some((t) => t.page === c.target?.page && t.sure) && !blankOn(graph, c.target!.page) ? 'dead' : 'unsure';
}

const blankOn = (graph: PlanGraph, page: number) => graph.sheets.find((s) => s.page === page)?.blank ?? 0;

/** Plain words for why a reference leads nowhere, or why that cannot be told. */
export function whyNot(graph: PlanGraph, c: Callout): string {
  if (c.status === 'no-sheet') {
    if (graph.listed.includes(sheetKey(c.sheet))) return `${c.sheet} is in the set's own list of sheets and not in this file.`;
    if (graph.part) return `${c.sheet} is not in this file, which looks like part of a larger set.`;
    if (graph.unread > 0) return `${c.sheet} was not found, but ${graph.unread === 1 ? 'one drawing in this file has' : `${graph.unread} drawings in this file have`} no number that can be read.`;
    return `There is no sheet ${c.sheet} in this file.`;
  }
  if (c.status === 'found' || !c.target) return '';
  const name = sheetName(graph, c.target.page);
  const ids = [...new Set(graph.titles.filter((t) => t.page === c.target!.page && t.sure).map((t) => t.id))].sort(byId);
  if (ids.length === 0) return `No numbered details could be read on ${name}.`;
  const blank = blankOn(graph, c.target.page);
  if (blank) return `${blank === 1 ? 'One marker' : `${blank} markers`} on ${name} cannot be read, because the lettering is drawn as lines.`;
  if (ids.length === 1) return `${name} has one detail, number ${ids[0]}.`;
  return `${name} has details ${join(ids)}.`;
}

export interface DeadGroup {
  key: string;
  details: string[];
  /** A marker on the drawing, as opposed to words in a note. */
  marker: boolean;
  sheet: string;
  printed: string;
  why: string;
  /** One entry for each sheet it is printed on. */
  places: { page: number; callout: Callout }[];
  count: number;
}

/** The same note is often printed on several sheets, so those are shown as one item. */
export function deadGroups(graph: PlanGraph, want: Verdict = 'dead'): DeadGroup[] {
  const groups = new Map<string, DeadGroup>();
  for (const c of graph.callouts) {
    if (verdict(graph, c) !== want) continue;
    const key = `${c.sheet.toUpperCase()}|${c.printed}`;
    let g = groups.get(key);
    if (!g) {
      g = { key, details: [], marker: c.kind === 'bubble', sheet: c.target ? sheetName(graph, c.target.page) : c.sheet, printed: c.printed, why: whyNot(graph, c), places: [], count: 0 };
      groups.set(key, g);
    }
    if (c.detail && !g.details.includes(c.detail)) g.details.push(c.detail);
    if (!g.places.some((p) => p.page === c.page)) g.places.push({ page: c.page, callout: c });
    g.count++;
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.places[0]!.page - b.places[0]!.page);
}
