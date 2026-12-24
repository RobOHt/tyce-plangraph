import type { Circle, PageMarks, TextRun } from '../src/engine/types';
import { boxAlong } from '../src/engine/text';

/** A run of text whose first letter starts at (x, y) on the baseline. */
export function run(str: string, x: number, y: number, size = 8, angle = 0): TextRun {
  const len = str.length * size * 0.55;
  const box = boxAlong(x, y, len, size, angle);
  return { str, cx: box.x + box.w / 2, cy: box.y + box.h / 2, len, size, angle, box };
}

/** A run centred on (cx, y). */
export function centred(str: string, cx: number, y: number, size = 8): TextRun {
  return run(str, cx - (str.length * size * 0.55) / 2, y, size);
}

export function page(n: number, runs: TextRun[], circles: Circle[] = [], width = 1224, height = 792): PageMarks {
  return { page: n, width, height, runs, circles };
}

/** A sheet with its number in the title block and some notes, so type sizes look like a real sheet. */
export function sheet(n: number, number: string, runs: TextRun[] = [], circles: Circle[] = []): PageMarks {
  const notes = ['PROVIDE BLOCKING AT ALL EDGES', 'ALL WORK TO MEET THE CODE', 'VERIFY DIMENSIONS ON SITE'].map((t, i) => run(t, 900, 60 + i * 12));
  return page(n, [...notes, run(number, 1120, 740, 26), ...runs], circles);
}

/** A drawing's title: a circled number with a name beside it. */
export function title(id: string, name: string, x: number, y: number): { runs: TextRun[]; circles: Circle[] } {
  const mark = centred(id, x, y, 10);
  return { runs: [mark, run(name, x + 14, y, 10)], circles: [{ cx: mark.cx, cy: mark.cy, r: 9 }] };
}

/** A marker: detail over sheet in a circle, or detail over two sheets. */
export function bubble(id: string, sheets: string[], x: number, y: number, r = 14): { runs: TextRun[]; circles: Circle[] } {
  const low = sheets.length === 1 ? [centred(sheets[0]!, x, y + 9, 7)] : [centred(sheets[0]!, x - 12, y + 9, 7), centred(sheets[1]!, x + 12, y + 9, 7)];
  return { runs: [centred(id, x, y - 2, 9), ...low], circles: [{ cx: x, cy: y, r: sheets.length === 1 ? r : r * 2 }] };
}
