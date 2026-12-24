import { describe, expect, it } from 'vitest';
import { deadGroups, verdict } from '../src/engine/explain';
import { buildGraph } from '../src/engine/graph';
import { readSheets, sheetKey } from '../src/engine/sheets';
import { joinRuns, sliceRun } from '../src/engine/text';
import type { Callout, Circle } from '../src/engine/types';
import { bubble, centred, page, run, sheet, title } from './fixtures';

const refs = (cs: Callout[]) => cs.map((c) => `${c.detail ?? '*'}/${sheetKey(c.sheet)} ${c.status}`);

/** A-101 holds the notes under test. S-501 has details 1 and 2, D5 has detail 1. */
function setWith(notes: ReturnType<typeof run>[], circles: Circle[] = []) {
  const one = title('1', 'WALL SECTION', 100, 400);
  const two = title('2', 'EAVE DETAIL', 500, 400);
  const d = title('1', 'TIE-DOWN', 100, 400);
  return buildGraph([
    sheet(1, 'A-101', notes, circles),
    sheet(2, 'S-501', [...one.runs, ...two.runs], [...one.circles, ...two.circles]),
    sheet(3, 'D5', d.runs, d.circles),
    sheet(4, 'D6'),
  ]);
}
const on = (g: ReturnType<typeof buildGraph>) => refs(g.callouts.filter((c) => c.page === 1));

describe('sheet numbers', () => {
  it('reads the number that sits in the same spot on every sheet, not the ones in notes', () => {
    const pages = ['A-101', 'A-102', 'S-501'].map((n, i) => sheet(i + 1, n, [run('SEE S-501', 100, 100), run('W12', 300, 300, 30)]));
    expect(readSheets(pages).map((s) => s.number)).toEqual(['A-101', 'A-102', 'S-501']);
  });
  it('reads numbers with a digit before the dash', () => {
    const pages = ['A1-603', 'A2-301', 'A2-312'].map((n, i) => sheet(i + 1, n));
    expect(readSheets(pages).map((s) => s.number)).toEqual(['A1-603', 'A2-301', 'A2-312']);
  });
  it('leaves a page without a title block unnumbered', () => {
    const pages = [page(1, [run('Cover', 100, 100, 40)]), sheet(2, 'A-101'), sheet(3, 'A-102')];
    expect(readSheets(pages).map((s) => s.number)).toEqual([null, 'A-101', 'A-102']);
  });
});

describe('text', () => {
  it('joins words and letters that were placed one at a time', () => {
    const word = (t: string, x: number) => run(t, x, 100, 10);
    const joined = joinRuns([word('G', 100), word('-', 105.6), word('102', 111.2), word('PLAN', 190)]);
    expect(joined.map((r) => r.str)).toEqual(['G-102', 'PLAN']);
  });
  it('does not join two letters printed on top of each other', () => {
    expect(joinRuns([run('A1', 100, 100, 10), run('C1', 100, 100.5, 10)]).map((r) => r.str)).toEqual(['A1', 'C1']);
  });
  it('puts a cut where the letters are', () => {
    const r = run('WWWiii', 0, 100, 10);
    expect(sliceRun(r, 0, 3).len / r.len).toBeGreaterThan(0.75);
  });
});

describe('written references', () => {
  it('follows the usual ways of writing one', () => {
    const g = setWith([
      run('NAILING PER 1/D5', 50, 100),
      run('See Detail 2, Sheet S-501.', 50, 130),
      run('See details 1 & 2 on Sheet S501 for framing', 50, 160),
      run('Refer to Sheet D6', 50, 190),
    ]);
    expect(on(g)).toEqual(['1/D5 found', '2/S501 found', '1/S501 found', '2/S501 found', '*/D6 found']);
  });
  it('says when the detail or the sheet is not there', () => {
    const g = setWith([run('See details 1, 4 & 5 on Sheet D5', 50, 100), run('See Sheet D6 or D7', 50, 130), run('SEE 3/S-504', 50, 160)]);
    expect(on(g)).toEqual(['1/D5 found', '4/D5 no-detail', '5/D5 no-detail', '*/D6 found', '*/D7 no-sheet', '3/S504 no-sheet']);
  });
  it('reads a reference that runs onto the next line once', () => {
    const g = setWith([run('Column connection type per detail 2', 50, 100), run('on sheet S-501 at upper floor', 50, 110)]);
    expect(on(g)).toEqual(['2/S501 found']);
    expect(g.callouts[0]!.boxes).toHaveLength(2);
  });
  it('reads the sheet first when it is written that way', () => {
    expect(on(setWith([run('SEE "EAVE DETAIL" S-501/2 FOR FLASHING', 50, 100)]))).toEqual(['2/S501 found']);
  });
  it('reads the sheet and then its details', () => {
    expect(on(setWith([run('COLUMN CLAMPS SEE S-501 SECTIONS 1 & 2', 50, 100), run('BRACKETS, SEE S-501, DETAILS 2 AND 3', 50, 130)]))).toEqual([
      '1/S501 found', '2/S501 found', '2/S501 found', '3/S501 no-detail',
    ]);
  });
  it('reports a sheet written differently from the rest only when a reference is plainly meant', () => {
    expect(on(setWith([run('BLOCKING, SEE 1/S-66 (SIM.)', 50, 100), run('BAR 3/S-66 TYP', 50, 130)]))).toEqual(['1/S66 no-sheet']);
  });
  it('treats a dash as this sheet', () => {
    const t = title('2', 'EAVE DETAIL', 300, 300);
    const g = setWith([run('COLLECTOR BEAM PER 2/-', 50, 100), ...t.runs], t.circles);
    expect(on(g)).toEqual(['2/A101 found']);
  });
  it('does not read fractions, dates, sizes or type marks as references', () => {
    const g = setWith(['1/2" PLYWOOD', 'ISSUED 12/24/2026', 'CONNECTION TYPES C2/C3', 'W8X21', 'N/A', '3/4 X 4 LAG', 'AND/OR', 'TYPE A1/A2'].map((s, i) => run(s, 50, 100 + i * 30)));
    expect(on(g)).toEqual([]);
  });
  it('does not count a sheet that names itself', () => {
    expect(on(setWith([run('SEE NOTES, SHEET A-101', 50, 100)]))).toEqual([]);
  });
});

describe('titles', () => {
  it('reads a name that takes two lines, even when the second is short', () => {
    const mark = centred('C4', 100, 304, 12);
    const g = buildGraph([sheet(1, 'A-101', [run('SEE C4/A-502', 50, 100)]), sheet(2, 'A-502', [mark, run('CORE WALL HEAD DETAIL AT NORTH WALL (SOUTH', 118, 286, 12), run('SIM.)', 118, 299, 12)], [{ cx: mark.cx, cy: mark.cy, r: 11 }])]);
    expect(on(g)).toEqual(['C4/A502 found']);
    expect(g.callouts[0]!.target!.name).toBe('CORE WALL HEAD DETAIL AT NORTH WALL (SOUTH SIM.)');
  });
  it('takes "detail 1" to mean 1A and 1B when that is how it is drawn', () => {
    const a = title('1A', 'BASE PLATE PLAN', 100, 400), b = title('1B', 'BASE PLATE SECTION', 500, 400);
    const g = buildGraph([sheet(1, 'A-101', [run('SEE DTL. 1/S-400', 50, 100)]), sheet(2, 'S-400', [...a.runs, ...b.runs], [...a.circles, ...b.circles])]);
    expect(on(g)).toEqual(['1/S400 found']);
  });
  it('leaves sample markers in the key to the symbols out of the dead ends', () => {
    const b = bubble('7', ['A101'], 200, 200);
    const g = buildGraph([sheet(1, 'G-001', [run('SYMBOLS', 100, 60, 14), ...b.runs], b.circles), sheet(2, 'A-101')]);
    expect(g.callouts).toEqual([]);
  });
});

describe('trust', () => {
  it('does not call a sheet missing while some drawings have no number that can be read', () => {
    const note = run('SEE 1/S-502 FOR FRAMING', 50, 100);
    const whole = buildGraph([sheet(1, 'A-101', [note]), sheet(2, 'S-501')]);
    expect(verdict(whole, whole.callouts[0]!)).toBe('dead');
    const gap = buildGraph([sheet(1, 'A-101', [note]), sheet(2, 'S-501'), page(3, [])]);
    expect(gap.unread).toBe(1);
    expect(verdict(gap, gap.callouts[0]!)).toBe('unsure');
    expect(deadGroups(gap)).toEqual([]);
  });
  it('does not call a detail missing on a sheet where no details could be read', () => {
    const g = buildGraph([sheet(1, 'A-101', [run('REFER TO 3/A-601 FOR FINISH', 50, 100)]), sheet(2, 'A-601')]);
    expect(g.callouts[0]!.status).toBe('no-detail');
    expect(verdict(g, g.callouts[0]!)).toBe('unsure');
  });
  it('does not count the small pages of a report around the set as unread drawings', () => {
    expect(buildGraph([page(1, [run('Foreword', 100, 100)], [], 612, 792), sheet(2, 'A-101'), sheet(3, 'A-102')]).unread).toBe(0);
  });
  it('reads an odd number in the title block, such as 01 or S4ex', () => {
    const odd = page(3, [run('PROVIDE BLOCKING', 900, 60), run('S4ex', 1120, 740, 26)]);
    expect(readSheets([sheet(1, 'S1'), sheet(2, 'S3'), odd]).map((s) => s.number)).toEqual(['S1', 'S3', 'S4ex']);
  });
});

describe('markers', () => {
  it('reads detail over sheet inside a circle', () => {
    const b = bubble('2', ['S-501'], 200, 200);
    expect(on(setWith(b.runs, b.circles))).toEqual(['2/S501 found']);
  });
  it('takes the second sheet when a marker names two, the cut and then the drawing', () => {
    const b = bubble('1', ['A101', 'S501'], 200, 200);
    expect(on(setWith(b.runs, b.circles))).toEqual(['1/S501 found']);
  });
  it('reads the numbers around an elevation mark, with the sheet in the middle', () => {
    const marks = [run('S-501', 200, 208, 7), run('1', 209, 178, 8), run('2', 236, 206, 8)];
    const g = setWith(marks, [{ cx: 210, cy: 202, r: 14, pointers: [-Math.PI / 2, 0] }]);
    expect(on(g)).toEqual(['1/S501 found', '2/S501 found']);
  });
  it('does not take a wall tag near an elevation mark for one of its numbers', () => {
    const marks = [run('S-501', 200, 208, 7), run('2', 236, 206, 8), run('1', 209, 178, 8)];
    expect(on(setWith(marks, [{ cx: 210, cy: 202, r: 14, pointers: [0] }]))).toEqual(['2/S501 found']);
  });
  it('reads the letter on top when an older one was left underneath', () => {
    const b = bubble('1', ['S-501'], 200, 200);
    const g = setWith([centred('9', 200, 198, 9), ...b.runs], b.circles);
    expect(on(g)).toEqual(['1/S501 found']);
  });
  it('takes a title that says where it is called from as a link back, not a detail to look for', () => {
    const b = bubble('3', ['S501'], 200, 200);
    const g = setWith([...b.runs, run('ELEVATION', 218, 199, 11), run('SCALE: 1/2" = 1\'-0"', 218, 211, 7)], b.circles);
    expect(on(g)).toEqual(['*/S501 found']);
    expect(g.titles.filter((t) => t.page === 1).map((t) => t.id)).toEqual(['3']);
  });
  it('ignores the same two lines without a circle, such as a list of sheets', () => {
    expect(on(setWith([run('D5', 50, 100), run('D6', 50, 110)]))).toEqual([]);
  });
  it('does not count the marker of a title as a reference', () => {
    const b = bubble('3', ['A101'], 200, 200);
    const g = setWith([...b.runs, run('ROOF SECTION', 218, 200, 10)], b.circles);
    expect(on(g)).toEqual([]);
    expect(g.titles.filter((t) => t.page === 1).map((t) => t.id)).toEqual(['3']);
  });
});
