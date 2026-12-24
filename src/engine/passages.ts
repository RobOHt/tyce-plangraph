import { relative, sameDirection, union } from './details';
import { sliceRun } from './text';
import type { Box, TextRun } from './types';

/** Lines of one note read together, so a reference split over two lines is still one reference. */
export interface Passage {
  text: string;
  parts: { run: TextRun; at: number }[];
}

/** Distance from the middle of the run back to its first letter, along the baseline. */
const startOf = (a: TextRun, b: TextRun) => relative(a, b).along - b.len / 2 + a.len / 2;

export function readPassages(runs: TextRun[]): Passage[] {
  // The line below: same lettering, one line down, and lined up on the left or on the middle.
  const below = new Map<TextRun, TextRun>();
  const taken = new Set<TextRun>();
  const byRow = [...runs].sort((a, b) => a.cy - b.cy);
  for (const a of runs) {
    let best: { run: TextRun; drop: number } | null = null;
    for (const b of byRow) {
      if (a === b || Math.abs(b.size - a.size) > a.size * 0.08 || !sameDirection(a, b)) continue;
      const r = relative(a, b);
      const drop = -r.up;
      if (drop < a.size * 0.85 || drop > a.size * 1.75) continue;
      if (Math.abs(startOf(a, b)) > a.size * 2.2 && Math.abs(r.along) > a.size * 1.2) continue;
      if (!best || drop < best.drop) best = { run: b, drop };
    }
    if (best && !taken.has(best.run)) {
      below.set(a, best.run);
      taken.add(best.run);
    }
  }
  const out: Passage[] = [];
  for (const run of runs) {
    if (taken.has(run)) continue;
    const parts: Passage['parts'] = [];
    let text = '';
    for (let r: TextRun | undefined = run; r; r = below.get(r)) {
      if (text) text += ' ';
      parts.push({ run: r, at: text.length });
      text += r.str;
    }
    out.push({ text, parts });
  }
  return out;
}

/** One box per printed line for the characters from `from` to `to`. */
export function boxesFor(p: Passage, from: number, to: number): Box[] {
  const out: Box[] = [];
  for (const { run, at } of p.parts) {
    const a = Math.max(from, at) - at;
    const b = Math.min(to, at + run.str.length) - at;
    if (b > a && run.str.slice(a, b).trim()) out.push(sliceRun(run, a, b).box);
  }
  return out;
}

/** The printed line that holds a character, for showing the reference in its own words. */
export function lineAt(p: Passage, from: number, to: number): string {
  const lines = p.parts.filter(({ run, at }) => at < to && at + run.str.length > from).map(({ run }) => run.str);
  return lines.join(' ');
}

export { union };
