import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pack, readSet } from '../scripts/read-set';
import { sheetName, verdict } from '../src/engine/explain';
import type { PlanGraph } from '../src/engine/types';

const dir = new URL('../public/sets/', import.meta.url).pathname;
const dead = (g: PlanGraph) => {
  const n: Record<string, number> = {};
  for (const c of g.callouts) if (verdict(g, c) === 'dead') n[`${c.detail ?? 'sheet'} ${c.sheet} on ${sheetName(g, c.page)}`] = (n[`${c.detail ?? 'sheet'} ${c.sheet} on ${sheetName(g, c.page)}`] ?? 0) + 1;
  return n;
};

describe('real drawing sets', () => {
  it('reads the FEMA garage plans, and the saved copy is what the code finds', async () => {
    const got = await readSet(`${dir}fema-p-1100-2b.pdf`);
    expect(pack(got)).toBe(readFileSync(`${dir}fema-p-1100-2b.json`, 'utf8'));
    expect(got.graph.unread).toBe(0);
    expect(got.graph.callouts).toHaveLength(452);
    // Each of these was looked up on the drawing, both the note and the sheet that it names.
    const six = ['S3.3-1.0', 'S3.6-1.0', 'S3.3-1.2', 'S3.6-1.2', 'S3.3-1.5', 'S3.6-1.5'];
    expect(dead(got.graph)).toEqual({
      ...Object.fromEntries(six.flatMap((s) => [[`4 D8 on ${s}`, 1], [`5 D8 on ${s}`, 1]])),
      '2 D5 on D1': 2,
      '2 D5 on D6': 1,
      'sheet D3.1 on D5': 1,
    });
  }, 60_000);

  it('reads the Living Light house, and the saved copy is what the code finds', async () => {
    const got = await readSet(`${dir}living-light.pdf`);
    expect(pack(got)).toBe(readFileSync(`${dir}living-light.json`, 'utf8'));
    expect(got.graph.sheets.filter((s) => s.number)).toHaveLength(95);
    expect(got.graph.callouts).toHaveLength(367);
    expect(dead(got.graph)).toEqual({
      'C4 A-501 on A-601': 4,
      'C4 A-504 on A-601': 2,
      'A4 A-504 on A-601': 2,
      'A3 M-201 on A-401': 1,
    });
    // The border's zone letter B is printed over this marker, and it was once read as detail B. It is one end of a section line, and the other end reads A1 too.
    const marks = got.graph.callouts.filter((c) => c.sheet === 'S-301' && sheetName(got.graph, c.page) === 'S-102');
    expect(marks.map((c) => `${c.detail} ${c.status}`)).toEqual(['A1 found', 'A1 found']);
  }, 60_000);
});
