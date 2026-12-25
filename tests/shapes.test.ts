import { describe, expect, it } from 'vitest';
import { detailArea } from '../src/engine/areas';
import { readShapes, type OpCodes } from '../src/engine/circles';
import { blankMarkers, fill, hiddenRuns, openMarkers, withDividers } from '../src/engine/read';
import { readSheetNames } from '../src/engine/outline';
import { readRuns } from '../src/engine/text';
import type { DetailTitle } from '../src/engine/types';

const OPS: OpCodes = { save: 1, restore: 2, transform: 3, constructPath: 4, fill: 5, eoFill: 6, fillStroke: 7, eoFillStroke: 8, paintFormXObjectBegin: 9, paintFormXObjectEnd: 10 };
const STROKE = 20;

type Op = [number, unknown[]];
/** A path the way pdf.js hands it over: what to do with it, its points, and its box. */
const path = (points: [number, number][], how = STROKE): Op => {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return [OPS.constructPath, [how, [points.flatMap(([x, y], i) => [i ? 1 : 0, x, y])], [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]]];
};
const ring = (cx: number, cy: number, r: number, from = 0, to = 1, n = 24): [number, number][] =>
  Array.from({ length: Math.round(n * (to - from)) + 1 }, (_, i) => { const a = 2 * Math.PI * (from + i / n); return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
const pageWith = (ops: Op[]) => ({
  getOperatorList: async () => ({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o[1]) }),
  getViewport: () => ({ transform: [1, 0, 0, 1, 0, 0] }),
}) as never;
const circles = async (ops: Op[]) => (await readShapes(pageWith(ops), OPS)).circles;

describe('circles', () => {
  it('finds one drawn as a single line', async () => {
    const [c] = await circles([path(ring(100, 80, 14))]);
    expect(c!.cx).toBeCloseTo(100, 1);
    expect(c!.cy).toBeCloseTo(80, 1);
    expect(c!.r).toBeCloseTo(14, 1);
  });
  it('finds one drawn as separate strokes, one after the other', async () => {
    const pts = ring(100, 80, 14);
    expect(await circles(pts.slice(1).map((p, i) => path([pts[i]!, p])))).toHaveLength(1);
  });
  it('adds up two halves, and does not take a half or a door swing for a circle', async () => {
    expect(await circles([path(ring(100, 80, 14, 0, 0.5)), path(ring(100, 80, 14, 0.5, 1))])).toHaveLength(1);
    expect(await circles([path(ring(100, 80, 14, 0, 0.5))])).toHaveLength(0);
    expect(await circles([path(ring(100, 80, 30, 0, 0.25))])).toHaveLength(0);
  });
  it('adds up two halves when one of them runs on along the edge of the pointer', async () => {
    const half: Op = [OPS.constructPath, [STROKE, [[0, 0, 18, 2, 0, 8, 8, 0, 18, 0, 2, 28, 0, 36, 8, 36, 18, 1, 43, 18]], [0, 0, 43, 18]]];
    expect(await circles([half, path(ring(18, 18, 18, 0, 0.5))])).toHaveLength(1);
    expect(await circles([half])).toHaveLength(0);
  });
  it('counts divided circles without any text, because their lettering is drawn as lines', async () => {
    const letters = (x: number) => [[-4, -7], [-1, -7], [-4, 6], [0, 6], [4, 6]].map(([dx, dy]) => path([[x + dx!, 80 + dy!], [x + dx! + 2, 82 + dy!], [x + dx!, 84 + dy!]]));
    const across = (x: number) => path([[x - 14, 80], [x + 14, 80]]);
    const { circles: found, lines, strokes } = await readShapes(pageWith([
      path(ring(100, 80, 14)), across(100), ...letters(100),
      // Text that can be read, a height mark with a second line, and a circle with nothing in it.
      path(ring(200, 80, 14)), across(200), ...letters(200),
      path(ring(300, 80, 14)), across(300), path([[300, 66], [300, 94]]), ...letters(300),
      path(ring(400, 80, 14)), across(400),
    ]), OPS);
    const text = { str: 'A1', cx: 200, cy: 74, len: 10, size: 8, angle: 0, box: { x: 195, y: 70, w: 10, h: 8 } };
    const marks = withDividers(found, lines);
    expect(marks.filter((c) => c.split).map((c) => Math.round(c.cx)).sort()).toEqual([100, 200, 400]);
    expect(blankMarkers(marks, strokes, [text]).map((c) => Math.round(c.cx))).toEqual([100]);
  });
  it('tells a square from a circle, and leaves out other boxes and zigzags', async () => {
    const [c, ...more] = await circles([path([[0, 0], [30, 0], [30, 30], [0, 30], [0, 0]]), path([[100, 0], [140, 0], [140, 30], [100, 30], [100, 0]]), path([[0, 0], [5, 9], [10, 0], [15, 9], [20, 0], [25, 9]])]);
    expect(more).toEqual([]);
    expect(c!.corners).toBe(4);
    expect(c!.r).toBeCloseTo(21.2, 1);
    expect(Math.abs(Math.sin(2 * c!.facing!))).toBeLessThan(0.01);
    const [turned] = await circles([path([[0, 0], [28, 11], [17, 39], [-11, 28], [0, 0]])]);
    expect(Math.abs(Math.sin(2 * (turned!.facing! - Math.atan2(11, 28))))).toBeLessThan(0.02);
    expect((await circles([path(ring(100, 80, 14, 0, 1, 12))]))[0]!.corners).toBeUndefined();
  });
  it('finds a triangle drawn as three strokes, whichever way each one runs', async () => {
    const a: [number, number] = [0, 35], b: [number, number] = [18, 0], c: [number, number] = [36, 35];
    for (const strokes of [[[a, b], [b, c], [c, a]], [[b, a], [b, c], [a, c]]] as [number, number][][][]) {
      const got = await circles(strokes.map((s) => path(s)));
      expect(got.map((q) => q.corners)).toEqual([3]);
    }
  });
  it('puts it in the right place inside a group that is moved and scaled', async () => {
    const [c] = await circles([[OPS.save, []], [OPS.transform, [2, 0, 0, 2, 50, 10]], [OPS.paintFormXObjectBegin, [[1, 0, 0, 1, 5, 5]]], path(ring(20, 20, 7)), [OPS.paintFormXObjectEnd, []], [OPS.restore, []], path(ring(300, 300, 9))]);
    expect([c!.cx, c!.cy, c!.r].map(Math.round)).toEqual([100, 60, 14]);
  });
  it('notes which way a solid arrowhead points', async () => {
    const [c] = await circles([path(ring(100, 80, 14)), path([[92, 66], [108, 66], [100, 58]], OPS.fill)]);
    expect(c!.pointers).toHaveLength(1);
    expect(c!.pointers![0]).toBeCloseTo(-Math.PI / 2, 1);
  });
});

describe('comments that AutoCAD leaves on lettering it draws as lines', () => {
  it('places one line, and reads upwards when the box is higher than it is wide', () => {
    const [r, ...more] = hiddenRuns('SEE DETAIL 7/E2', { x: 100, y: 50, w: 125, h: 21 });
    expect(more).toEqual([]);
    expect([r!.size, r!.cx, r!.cy].map(Math.round)).toEqual([14, 163, 61]);
    expect(hiddenRuns('SEE DETAIL 7/E2', { x: 100, y: 50, w: 21, h: 125 })[0]!.angle).toBeCloseTo(-Math.PI / 2);
    expect(hiddenRuns('7', { x: 0, y: 0, w: 12, h: 21 })).toHaveLength(1);
  });
  it('shares out the words over lines of the lengths that are drawn', () => {
    expect(fill('5. CONCRETE CURB TRANSITION AS PER DETAIL 10 ON DRAWING C5. 6. PROVIDE NEW MEDIAN'.split(' '), [480, 110, 220])).toEqual(['5. CONCRETE CURB TRANSITION AS PER DETAIL 10 ON', 'DRAWING C5.', '6. PROVIDE NEW MEDIAN']);
    // The second line is drawn a little long, and the indent still shows where the next item starts.
    expect(fill('1. NEW GATE ON DRAWING C5. 2. NEW CURB AS PER DETAIL 6'.split(' '), [150, 120, 270], [false, true, false])).toEqual(['1. NEW GATE ON', 'DRAWING C5.', '2. NEW CURB AS PER DETAIL 6']);
  });
  it('works out where the lines of a paragraph end', () => {
    // Three lines of lettering 10 high: 21 for the first and 16.5 for each one after it.
    const lines = hiddenRuns('REFER TO DETAIL 8 ON DRAWING C5 FOR REINFORCING. SLOPE CONCRETE RAMP', { x: 0, y: 0, w: 215, h: 54 });
    expect(lines.map((l) => l.str)).toEqual(['REFER TO DETAIL 8 ON', 'DRAWING C5 FOR REINFORCING.', 'SLOPE CONCRETE RAMP']);
    expect(lines[1]!.cy - lines[0]!.cy).toBeCloseTo(16.5, 1);
  });
});

describe('markers without a circle', () => {
  const at = (str: string, cx: number, cy: number) => ({ str, cx, cy, len: str.length * 5, size: 9, angle: 0, box: { x: cx - 10, y: cy - 5, w: 20, h: 10 } });
  it('takes a number over a sheet number when an open arrow stands beside them', async () => {
    const { tips } = await readShapes(pageWith([path([[118, 91], [126, 102]]), path([[126, 102], [118, 113]])]), OPS);
    expect(tips).toHaveLength(1);
    expect(tips[0]!.turn).toBeCloseTo(0, 2);
    const pair = [at('1', 106, 97), at('A3.0', 106, 108)];
    expect(openMarkers(tips, pair)).toHaveLength(1);
    expect(openMarkers([], pair)).toHaveLength(0);
    expect(openMarkers(tips, [at('1', 106, 80), at('A3.0', 106, 108)])).toHaveLength(0);
  });
});

describe('text of a page', () => {
  const page = (items: { str: string; x: number; y: number; w: number }[]) => ({
    getViewport: () => ({ transform: [1, 0, 0, -1, 0, 792] }),
    getTextContent: async () => ({ items: items.map((i) => ({ str: i.str, transform: [10, 0, 0, 10, i.x, i.y], width: i.w })) }),
  }) as never;
  it('reads every kind of hyphen and space as the plain one', async () => {
    const runs = await readRuns(page([{ str: 'A\u2010101', x: 100, y: 700, w: 30 }, { str: 'S\u2011102', x: 100, y: 600, w: 30 }, { str: 'SHEET\u00a0D5', x: 100, y: 500, w: 50 }]));
    expect(runs.map((r) => r.str)).toEqual(['A-101', 'S-102', 'SHEET D5']);
  });
  it('undoes the shift of a font that has lost its table of letters', async () => {
    const shift = (s: string) => [...s].map((c) => String.fromCharCode(c.charCodeAt(0) - 29)).join('');
    const items = [{ str: shift('12'), fontName: 'F1' }, { str: shift('A7.00'), fontName: 'F1' }, { str: 'PRO\u0001ECT DETAIL \u0010', fontName: 'F2' }].map((i, k) => ({ ...i, transform: [10, 0, 0, 10, 100, 700 - k * 100], width: 40 }));
    const runs = await readRuns({ getViewport: () => ({ transform: [1, 0, 0, -1, 0, 792] }), getTextContent: async () => ({ items }) } as never);
    expect(runs.map((r) => r.str)).toEqual(['12', 'A7.00', 'PRO\u0001ECT DETAIL \u0010']);
  });
  it('measures from the top left corner', async () => {
    const [r] = await readRuns(page([{ str: 'NOTE', x: 100, y: 700, w: 28 }]));
    expect(r!.box.x).toBeCloseTo(100, 0);
    expect(r!.cy).toBeGreaterThan(84);
    expect(r!.cy).toBeLessThan(92);
  });
});

describe('the picture on the card', () => {
  const at = (id: string, x: number, y: number, w = 160): DetailTitle => ({ page: 1, id, name: id, box: { x, y, w, h: 16 }, nameBox: { x, y, w, h: 16 }, sure: true });
  const size = { width: 1224, height: 792 };
  it('runs up to the row above and across to the next title', () => {
    const all = [at('1', 90, 380), at('2', 370, 380), at('3', 650, 380), at('4', 90, 740), at('5', 370, 740)];
    const a = detailArea(all[3]!, all, size);
    expect(a.y).toBeGreaterThan(395);
    expect(a.y).toBeLessThan(420);
    expect(a.x + a.w).toBeLessThan(370);
    expect(a.y + a.h).toBeGreaterThan(756);
  });
  it('is not cut off by a title in the next column', () => {
    const all = [at('1', 90, 740, 100), at('2', 520, 600)];
    expect(detailArea(all[0]!, all, size).y).toBeLessThan(400);
  });
});

describe('bookmarks', () => {
  it('gives sheet names by number, at any depth', async () => {
    const doc = { getOutline: async () => [{ title: 'Plan Set', items: [{ title: 'D8 - Structural Details', items: [] }, { title: 'A-501  WALL  SECTIONS', items: [] }, { title: 'Back Cover', items: [] }] }] } as never;
    expect(await readSheetNames(doc)).toEqual({ D8: 'Structural Details', A501: 'WALL SECTIONS' });
  });
});
