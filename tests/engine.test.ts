import { describe, expect, it } from 'vitest';
import { deadGroups, verdict, whyNot } from '../src/engine/explain';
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
  it('follows a note that names a sheet without the word sheet', () => {
    const g = setWith([run('REFERENCE S-501 FOR BRACING', 50, 100), run('ALSO SEE S-509 AND D6', 50, 130), run('WELDED PER D5', 50, 160)]);
    expect(on(g)).toEqual(['*/S501 found', '*/S509 no-sheet', '*/D6 found']);
  });
  it('finds S4ex when the note says Sheet S4-ex', () => {
    const g = buildGraph([sheet(1, 'S1', [run('SEE SHEET S4-ex FOR AN EXAMPLE', 50, 100)]), sheet(2, 'S4'), sheet(3, 'S4ex')]);
    expect(g.callouts.map((c) => [c.sheet, c.target!.page])).toEqual([['S4-ex', 3]]);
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
    // On a plan that has a small key in a corner, the other markers are meant.
    const plan = bubble('7', ['A101'], 700, 300);
    expect(buildGraph([sheet(1, 'A-102', [run('SYMBOL LEGEND', 100, 500, 14), ...plan.runs], plan.circles), sheet(2, 'A-101')]).callouts).toHaveLength(1);
  });
});

describe('border', () => {
  it('leaves out zone letters, even when one is printed over a marker', () => {
    const zone = () => ['A', 'B', 'C'].map((z, i) => run(z, 40, 200 + i * 150, 9));
    const b = bubble('A1', ['S-501'], 43, 352);
    const t = title('A1', 'LONGITUDINAL SECTION', 100, 400);
    const pages = [sheet(1, 'S-101', [...b.runs, ...zone()], b.circles), sheet(2, 'S-501', [...t.runs, ...zone()], t.circles), sheet(3, 'S-502', zone()), sheet(4, 'S-503', zone())];
    expect(on(buildGraph(pages))).toEqual(['A1/S501 found']);
  });
});

describe('trust', () => {
  it('does not call sheets missing when the file is part of a larger set', () => {
    const notes = ['SEE 1/A-502', 'SEE 2/A-503', 'SEE 3/A-504', 'SEE 4/A-505', 'SEE 5/S-501'].map((t, i) => run(t, 50, 100 + i * 30));
    const g = buildGraph([sheet(1, 'A-101', notes), sheet(2, 'A-102'), sheet(3, 'S-101')]);
    expect(g.part).toBe(true);
    expect(new Set(g.callouts.map((c) => verdict(g, c)))).toEqual(new Set(['unsure']));
  });
  it('says when a missing sheet is in the set\'s own list of sheets', () => {
    const list = ['A-101', 'A-102', 'A-501', 'A-502', 'S-101'].map((n, i) => run(n, 500, 100 + i * 14));
    const g = buildGraph([sheet(1, 'A-101', [run('SHEET INDEX', 500, 80, 12), ...list, run('SEE 1/A-502 AND 2/A-509', 50, 100)]), sheet(2, 'A-102'), sheet(3, 'A-501'), sheet(4, 'S-101')]);
    expect(g.listed).toEqual(['A502']);
    expect(g.callouts.map((c) => `${c.sheet} ${verdict(g, c)}`)).toEqual(['A-502 unsure', 'A-509 dead']);
  });
  it('does not call a sheet missing while some drawings have no number that can be read', () => {
    const note = run('SEE 1/S-502 FOR FRAMING', 50, 100);
    const whole = buildGraph([sheet(1, 'A-101', [note]), sheet(2, 'S-501')]);
    expect(verdict(whole, whole.callouts[0]!)).toBe('dead');
    const gap = buildGraph([sheet(1, 'A-101', [note]), sheet(2, 'S-501'), page(3, [])]);
    expect(gap.unread).toBe(1);
    expect(verdict(gap, gap.callouts[0]!)).toBe('unsure');
    expect(deadGroups(gap)).toEqual([]);
  });
  it('does not call a detail missing on a sheet with markers that cannot be read', () => {
    const t = title('1', 'WALL SECTION', 100, 400), notes = [run('SEE 2/A-501', 50, 100)];
    const all = (blank: number) => buildGraph([sheet(1, 'A-101', notes), { ...sheet(2, 'A-501', t.runs, t.circles), blank }]);
    expect(verdict(all(0), all(0).callouts[0]!)).toBe('dead');
    expect(verdict(all(3), all(3).callouts[0]!)).toBe('unsure');
    expect(whyNot(all(3), all(3).callouts[0]!)).toBe('3 markers on A-501 cannot be read, because the lettering is drawn as lines.');
  });
  it('does not call a detail missing on a sheet where no details could be read', () => {
    const g = buildGraph([sheet(1, 'A-101', [run('REFER TO 3/A-601 FOR FINISH', 50, 100)]), sheet(2, 'A-601')]);
    expect(g.callouts[0]!.status).toBe('no-detail');
    expect(verdict(g, g.callouts[0]!)).toBe('unsure');
  });
  it('does not count the small pages of a report around the set as unread drawings', () => {
    expect(buildGraph([page(1, [run('Foreword', 100, 100)], [], 612, 792), sheet(2, 'A-101'), sheet(3, 'A-102')]).unread).toBe(0);
  });
  it('looks for the sheet number at the edge, not at a large number in the middle that also changes', () => {
    const pages = ['A-101', 'A-102', 'A-103'].map((n, i) => page(i + 1, [run('PROVIDE BLOCKING', 900, 60), run(`B-20${i + 1}`, 560, 400, 40), run(n, 1120, 740, 26)]));
    expect(readSheets(pages).map((s) => s.number)).toEqual(['A-101', 'A-102', 'A-103']);
  });
  it('reads an odd number in the title block, such as 01 or S4ex', () => {
    const odd = page(3, [run('PROVIDE BLOCKING', 900, 60), run('S4ex', 1120, 740, 26)]);
    expect(readSheets([sheet(1, 'S1'), sheet(2, 'S3'), odd]).map((s) => s.number)).toEqual(['S1', 'S3', 'S4ex']);
  });
});

describe('titles beside markers', () => {
  it('does not take a marker beside some capitals for the title of a drawing', () => {
    // 1 over A-503 points to a sheet. "UNDERSIDE OF" is a height mark next to it, not a name.
    const b = bubble('1', ['S-501'], 200, 200), t = title('1', 'SILL DETAIL', 100, 400), stray = bubble('1', ['A-101'], 700, 250);
    const g = buildGraph([sheet(1, 'A-101', b.runs, b.circles), sheet(2, 'S-501', [...stray.runs, run('UNDERSIDE OF', 722, 250, 11), ...t.runs], [...stray.circles, ...t.circles])]);
    expect(g.callouts.filter((c) => c.page === 1).map((c) => c.target!.name)).toEqual(['SILL DETAIL']);
  });
  it('gives each name to one marker, on the side the set prints them', () => {
    const one = title('1', 'RAMP MODULE', 100, 400), two = title('2', 'PLANTER MODULE', 206, 400);
    const g = buildGraph([sheet(1, 'A-101', [run('SEE 1/A-501 AND 2/A-501', 50, 100)]), sheet(2, 'A-501', [...one.runs, ...two.runs], [...one.circles, ...two.circles])]);
    expect(g.callouts.map((c) => c.target!.name)).toEqual(['RAMP MODULE', 'PLANTER MODULE']);
  });
  it('accepts a boxed marker, a number over the sheet\'s own number', () => {
    const g = buildGraph([sheet(1, 'A-101', [run('SEE SCHEDULE 2/A-501', 50, 100)]), sheet(2, 'A-501', [centred('2', 100, 400, 8), centred('A-501', 100, 409, 7), run('FOOTING SCHEDULE', 118, 402, 10)])]);
    expect(on(g)).toEqual(['2/A501 found']);
  });
  it('finds the name at the far end of a title line, when the marker names its own sheet', () => {
    const b = bubble('3', ['A-102'], 420, 400);
    const g = buildGraph([sheet(1, 'A-101', [run('SEE 3/A-102', 50, 100)]), sheet(2, 'A-102', [...b.runs, run('IMAGING ROOM PLAN', 100, 396, 11), run('1:50', 100, 410, 7)], b.circles)]);
    expect(g.titles.map((t) => `${t.id} ${t.name}`)).toEqual(['3 IMAGING ROOM PLAN']);
  });
  it('leaves out names that belong to the title block', () => {
    const grid = () => ({ runs: [centred('2', 1050, 300, 10), run('BSA ENGINEERING LTD', 1064, 300, 12)], circles: [{ cx: 1050, cy: 297, r: 9 }] });
    const g = buildGraph(['A-101', 'A-102', 'A-103', 'A-104', 'A-105'].map((n, i) => sheet(i + 1, n, grid().runs, grid().circles)));
    expect(g.titles).toEqual([]);
    // On one sheet alone, the column above the sheet's number gives it away.
    const one = { runs: [centred('2', 1106, 300, 10), run('SINO ENGINEERING LTD', 1120, 300, 12)], circles: [{ cx: 1106, cy: 297, r: 9 }] };
    expect(buildGraph([sheet(1, 'A-101', one.runs, one.circles), sheet(2, 'A-102')]).titles).toEqual([]);
  });
  it('does not claim that a detail is missing when the only titles may be lines of a table', () => {
    const g = buildGraph([sheet(1, 'A-101', [run('SEE 3/A-102', 50, 100)]), sheet(2, 'A-102', [run('1', 100, 400, 12), run('ISSUED FOR TENDER', 112, 400, 12)])]);
    expect(g.titles).toHaveLength(1);
    expect(verdict(g, g.callouts[0]!)).toBe('unsure');
  });
  it('does not read a north arrow as a title', () => {
    const n = title('N', 'MAIN STREET', 100, 400);
    expect(buildGraph([sheet(1, 'A-101', n.runs, n.circles)]).titles).toEqual([]);
  });
  it('reads a name in lower case when the circle or a scale shows that it is a title', () => {
    const t = title('2', 'East Wall - Laundry', 100, 400), note = title('3', 'Laundry sink as', 100, 200);
    const scale = run('1 : 20', t.runs[1]!.box.x, 412, 8);
    const g = buildGraph([sheet(1, 'A-101', [run('SEE 2/A-402', 50, 100)]), sheet(2, 'A-402', [...t.runs, scale, ...note.runs], [...t.circles, ...note.circles])]);
    expect(g.titles.map((x) => `${x.id} ${x.name}`)).toEqual(['2 East Wall - Laundry']);
    const own = bubble('4', ['A-402'], 100, 400);
    expect(buildGraph([sheet(1, 'A-101'), sheet(2, 'A-402', [...own.runs, run('Site image', 120, 400, 11)], own.circles)]).titles.map((x) => x.name)).toEqual(['Site image']);
  });
  it('knows drawing A1 on sheet A1 by the circle that holds the number twice', () => {
    const b = bubble('A1', ['A1'], 100, 400, 16);
    const mark = bubble('A1', ['A1'], 300, 300, 16);
    const g = buildGraph([sheet(1, 'A2', mark.runs, mark.circles), sheet(2, 'A1', [...b.runs, run('ROOF PLAN', 120, 400, 10)], b.circles)]);
    expect(g.titles.map((t) => `${t.id} ${t.name}`)).toEqual(['A1 ROOF PLAN']);
    expect(on(g)).toEqual(['A1/A1 found']);
  });
  it('leaves out the key to the symbols, a tight column of numbers with names', () => {
    const items = ['SINK', 'MIRROR', 'HAND DRYER', 'BENCH'].map((name, i) => title(String(i + 1), name, 100, 300 + i * 24));
    const g = buildGraph([sheet(1, 'A-101', items.flatMap((t) => t.runs), items.flatMap((t) => t.circles))]);
    expect(g.titles).toEqual([]);
  });
  it('does not give the number of one room the name of the next', () => {
    const g = buildGraph([sheet(1, 'A-101', [run('10', 200, 218, 10), run('SHOWER', 230, 204, 10)])]);
    expect(g.titles).toEqual([]);
  });
  it('takes a number in a triangle for a title only when the name is as large as the others', () => {
    const scaled = Array.from({ length: 11 }, (_, i) => { const t = title(String(i + 1), 'WALL SECTION', 60 + (i % 4) * 200, 200 + Math.floor(i / 4) * 150); return { runs: [...t.runs, run('1:50', t.runs[1]!.box.x, t.runs[1]!.cy + 14, 7)], circles: t.circles }; });
    const triangle = (id: string, name: string, x: number, size: number) => ({ runs: [centred(id, x, 700, size), run(name, x + 16, 700, size)], circles: [{ cx: x, cy: 697, r: 14, corners: 3 as const, facing: 0 }] });
    const big = triangle('1A', 'BATH ELEVATION', 100, 10), small = triangle('2', 'REVISED WALL', 500, 9.5 * 0.9);
    const all = [...scaled, big, small];
    const g = buildGraph([sheet(1, 'A-101', all.flatMap((t) => t.runs), all.flatMap((t) => t.circles))]);
    expect(g.titles.map((t) => t.id)).toContain('1A');
    expect(g.titles.map((t) => t.name)).not.toContain('REVISED WALL');
  });
  it('takes the sheet number from its titles when the title block cannot be read', () => {
    const t = (n: string, id: string, x: number) => { const b = bubble(id, [n], x, 300); return { runs: [...b.runs, run('WALL SECTION', x + 18, 300, 10), run('1:50', x + 18, 312, 7)], circles: b.circles }; };
    const full = (n: string, page: number) => { const a = t(n, '1', 100), b = t(n, '2', 500); return sheet(page, n, [...a.runs, ...b.runs], [...a.circles, ...b.circles]); };
    const a = t('A-503', '1', 100), b = t('A-503', '2', 500);
    const g = buildGraph([full('A-501', 1), full('A-502', 2), page(3, [run('ALL WORK TO MEET THE CODE', 900, 60), ...a.runs, ...b.runs], [...a.circles, ...b.circles])]);
    expect(g.sheets.map((s) => s.number)).toEqual(['A-501', 'A-502', 'A-503']);
  });
});

describe('markers', () => {
  it('uses the numbers at the pointers when only a tag is inside', () => {
    const marks = [run('S-501', 200, 208, 7), run('F1', 212, 199, 7), run('1', 209, 178, 8), run('2', 236, 206, 8)];
    expect(on(setWith(marks, [{ cx: 210, cy: 202, r: 14, pointers: [-Math.PI / 2, 0] }]))).toEqual(['1/S501 found', '2/S501 found']);
  });
  it('is not misled by a tag printed over the middle of a marker', () => {
    const b = bubble('2', ['S-501'], 200, 200, 16);
    expect(on(setWith([run('9', 198, 204, 6), ...b.runs], b.circles))).toEqual(['2/S501 found']);
  });
  it('treats A-1 and A1 as the same detail', () => {
    const t = title('A-1', 'LIGHTING PLAN', 100, 400);
    expect(on(buildGraph([sheet(1, 'E-101', [run('SEE A1/E-102', 50, 100)]), sheet(2, 'E-102', t.runs, t.circles)]))).toEqual(['A1/E102 found']);
  });
  it('takes the lower number for the sheet when both look like one, in whatever order they were drawn', () => {
    const t = title('D1', 'WALL SECTION', 100, 400), b = bubble('D1', ['A3'], 200, 200);
    for (const runs of [b.runs, [...b.runs].reverse()]) {
      expect(on(buildGraph([sheet(1, 'A1', runs, b.circles), sheet(2, 'A3', t.runs, t.circles), sheet(3, 'D2')]))).toEqual(['D1/A3 found']);
    }
  });
  it('does not take a larger circle around an elevation mark for a marker', () => {
    const marks = [centred('S-501', 210, 206, 7), centred('1', 210, 181, 8), centred('D5', 210, 235, 8)];
    const mark = { cx: 210, cy: 203, r: 14, pointers: [-Math.PI / 2] };
    expect(on(setWith(marks, [{ cx: 212, cy: 206, r: 40 }, mark]))).toEqual(['1/S501 found']);
  });
  it('reads the numbers on the sides of a square, straight or turned', () => {
    const at = (id: string, a: number) => centred(id, 210 + 25 * Math.cos(a), 206 + 25 * Math.sin(a), 8);
    for (const turn of [0, 0.4]) {
      const marks = [centred('S-501', 210, 206, 8), at('1', turn), at('2', turn - Math.PI / 2), run('9', 236, 236, 8)];
      expect(new Set(on(setWith(marks, [{ cx: 210, cy: 203, r: 25, corners: 4, facing: turn }])))).toEqual(new Set(['1/S501 found', '2/S501 found']));
    }
  });
  it('reads a marker that is turned past the vertical, with the detail under the sheet', () => {
    const at = (str: string, dx: number, dy: number) => { const r = run(str, 0, 0, 8, 1); return { ...r, cx: 210 + dx, cy: 200 + dy, box: { x: 210 + dx - 8, y: 200 + dy - 8, w: 16, h: 16 } }; };
    expect(on(setWith([at('S-501', 6, -4), at('2', -6, 4)], [{ cx: 210, cy: 200, r: 16 }]))).toEqual(['2/S501 found']);
  });
  it('looks past the dashes that a program leaves in a marker', () => {
    const b = bubble('2', ['S-501'], 200, 200);
    const dashes = [centred('-', 200, 198, 9), centred('-', 200, 209, 7)];
    expect(on(setWith([...b.runs, ...dashes, ...dashes, ...dashes, ...dashes], b.circles))).toEqual(['2/S501 found']);
  });
  it('adds the letter when an office leaves it out', () => {
    const b = bubble('2', ['102'], 200, 200), t = title('2', 'WALL SECTION', 100, 400), tag = bubble('2', ['105'], 400, 200);
    expect(on(buildGraph([sheet(1, 'A-101', [...b.runs, ...tag.runs], [...b.circles, ...tag.circles]), sheet(2, 'A-102', t.runs, t.circles)]))).toEqual(['2/A102 found']);
  });
  it('trusts a circle with a line through it, also when the numbers look unusual', () => {
    const b = bubble('302', ['S03'], 200, 200), loose = bubble('302', ['S03'], 400, 200);
    const g = buildGraph([sheet(1, 'A-101', [...b.runs, ...loose.runs], [{ ...b.circles[0]!, split: true }, ...loose.circles]), sheet(2, 'A-102')]);
    expect(on(g)).toEqual(['302/S03 no-sheet']);
  });
  it('does not take a title mark without a name for a reference', () => {
    const b = bubble('D', ['A-101'], 300, 300);
    const g = buildGraph([sheet(1, 'A-101', [...b.runs, centred('SCALE/ÉCHELLE 1:10', 300, 322, 7), run('SEE DETAIL D/A-101', 600, 500)], b.circles), sheet(2, 'A-102')]);
    expect(on(g)).toEqual(['D/A101 found']);
  });
  it('reads notes in French', () => {
    const t = title('PD1', 'ROOF ANCHOR', 100, 400);
    const g = buildGraph([sheet(1, 'A-101', [run('SE RÉFÉRER AU DÉTAIL PD01 SUR LE DESSIN S-103.', 50, 100), run('VOIR DESSIN S-103', 50, 140)]), sheet(2, 'S-103', t.runs, t.circles)]);
    expect(g.callouts.map((c) => `${c.detail ?? '*'}/${c.sheet}`)).toEqual(['PD01/S-103', '*/S-103']);
  });
  it('reads a marker that always has the sheet on top', () => {
    const marks = [centred('S501', 200, 198, 8), centred('2', 200, 211, 8)];
    expect(on(setWith(marks, [{ cx: 200, cy: 200, r: 14 }]))).toEqual(['2/S501 found']);
  });
  it('reads details that are numbered after their sheet', () => {
    const b = bubble('501B', ['S-501'], 200, 200), t = bubble('501B', ['S-501'], 100, 400);
    const g = buildGraph([sheet(1, 'A-101', [...b.runs, run('REFER TO DETAIL S501B ON PAGE S-501', 50, 100)], b.circles), sheet(2, 'S-501', [...t.runs, run('TYPICAL CHASE', 118, 400, 10)], t.circles)]);
    expect(on(g).sort()).toEqual(['501B/S501 found', 'S501B/S501 found']);
  });
  it('reads a number at the tip of a solid triangle on a square', () => {
    const sheetNumber = centred('S-501', 210, 206, 8);
    const c = { cx: 210, cy: 203, r: 20, corners: 4 as const, facing: 0, pointers: [Math.PI / 2] };
    expect(on(setWith([sheetNumber, centred('2', 210, 240, 8), centred('1', 244, 206, 8)], [c]))).toEqual(['2/S501 found']);
  });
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
  it('does not take a weight for a reference', () => {
    expect(on(buildGraph([sheet(1, 'M1', [run('FIBROUS GLASS, UNTREATED 305 G/M2.', 50, 100)]), sheet(2, 'M2')]))).toEqual([]);
    expect(on(buildGraph([sheet(1, 'A1', [run('LEGEND - SHEET A2/A3', 50, 100)]), sheet(2, 'A2'), sheet(3, 'A3')])).filter((c) => !c.startsWith('*'))).toEqual([]);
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
