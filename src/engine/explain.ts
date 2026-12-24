import type { Callout, PlanGraph } from './types';

export function join(words: string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

export function sheetName(graph: PlanGraph, page: number): string {
  return graph.sheets.find((s) => s.page === page)?.number ?? `page ${page}`;
}

const byId = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** Plain words for why a reference leads nowhere. */
export function whyNot(graph: PlanGraph, c: Callout): string {
  if (c.status === 'no-sheet') return `There is no sheet ${c.sheet} in this set.`;
  if (c.status === 'found' || !c.target) return '';
  const name = sheetName(graph, c.target.page);
  const ids = [...new Set(graph.titles.filter((t) => t.page === c.target!.page).map((t) => t.id))].sort(byId);
  if (ids.length === 0) return `No numbered details could be read on ${name}.`;
  if (ids.length === 1) return `${name} has one detail, number ${ids[0]}.`;
  return `${name} has details ${join(ids)}.`;
}

export interface DeadGroup {
  key: string;
  details: string[];
  sheet: string;
  printed: string;
  why: string;
  /** One entry for each sheet it is printed on. */
  places: { page: number; callout: Callout }[];
  count: number;
}

/** The same note is often printed on several sheets, so those are shown as one item. */
export function deadGroups(graph: PlanGraph): DeadGroup[] {
  const groups = new Map<string, DeadGroup>();
  for (const c of graph.callouts) {
    if (c.status === 'found') continue;
    const key = `${c.sheet.toUpperCase()}|${c.printed}`;
    let g = groups.get(key);
    if (!g) {
      g = { key, details: [], sheet: c.target ? sheetName(graph, c.target.page) : c.sheet, printed: c.printed, why: whyNot(graph, c), places: [], count: 0 };
      groups.set(key, g);
    }
    if (c.detail && !g.details.includes(c.detail)) g.details.push(c.detail);
    if (!g.places.some((p) => p.page === c.page)) g.places.push({ page: c.page, callout: c });
    g.count++;
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.places[0]!.page - b.places[0]!.page);
}
