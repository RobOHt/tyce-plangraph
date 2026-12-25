import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { readShapes, type Line, type OpCodes, type Tip } from './circles';
import { DETAIL_ID, relative, sameDirection } from './details';
import { SHEET_NUMBER } from './sheets';
import { readRuns } from './text';
import type { Box, Circle, PageMarks, TextRun } from './types';

export async function readPage(doc: PDFDocumentProxy, n: number, codes: OpCodes): Promise<PageMarks> {
  const page = await doc.getPage(n);
  const { width, height } = page.getViewport({ scale: 1 });
  const [plain, comments, shapes] = await Promise.all([readRuns(page), readHidden(page), readShapes(page, codes)]);
  const near = byPlace(shapes.strokes);
  const hidden = comments.flatMap(({ str, box }) => hiddenRuns(str, box, near));
  const runs = hidden.length ? [...plain, ...hidden.filter((h) => !plain.some((r) => Math.hypot(r.cx - h.cx, r.cy - h.cy) < h.size))] : plain;
  page.cleanup();
  const circles = withDividers(shapes.circles, shapes.lines);
  const blank = blankMarkers(circles, shapes.strokes, runs).length;
  return { page: n, width, height, runs, circles: [...circles, ...openMarkers(shapes.tips, runs)], paths: shapes.paths, blank };
}

/**
 * AutoCAD draws the lettering of its own fonts as lines, and by default writes the words into comments that sit
 * right on top of them. When a file still has those, they can be read like any other text.
 */
async function readHidden(page: PDFPageProxy): Promise<{ str: string; box: Box }[]> {
  const notes = (await page.getAnnotations()) as { titleObj?: { str?: string }; contentsObj?: { str?: string }; rect: number[] }[];
  const [a, b, c, d, e, f] = page.getViewport({ scale: 1 }).transform as [number, number, number, number, number, number];
  const out: { str: string; box: Box }[] = [];
  for (const { titleObj, contentsObj, rect } of notes) {
    const str = contentsObj?.str?.trim().replace(/\s+/g, ' ');
    if (!str || !/^AutoCAD SHX/.test(titleObj?.str ?? '')) continue;
    const xs = [rect[0]!, rect[2]!].flatMap((x) => [rect[1]!, rect[3]!].map((y) => a * x + c * y + e)), ys = [rect[0]!, rect[2]!].flatMap((x) => [rect[1]!, rect[3]!].map((y) => b * x + d * y + f));
    const x = Math.min(...xs), y = Math.min(...ys);
    out.push({ str, box: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y } });
  }
  return out;
}

type Near = (b: Box) => [number, number][];

/** Small strokes by place, so the ones inside a box are found without going through all of them. */
function byPlace(strokes: number[]): Near {
  const SIZE = 60;
  const cells = new Map<string, [number, number][]>();
  for (let i = 0; i < strokes.length; i += 2) {
    const k = `${Math.floor(strokes[i]! / SIZE)},${Math.floor(strokes[i + 1]! / SIZE)}`;
    const cell = cells.get(k);
    if (cell) cell.push([strokes[i]!, strokes[i + 1]!]);
    else cells.set(k, [[strokes[i]!, strokes[i + 1]!]]);
  }
  return (b) => {
    const out: [number, number][] = [];
    for (let i = Math.floor(b.x / SIZE); i <= Math.floor((b.x + b.w) / SIZE); i++)
      for (let j = Math.floor(b.y / SIZE); j <= Math.floor((b.y + b.h) / SIZE); j++)
        for (const s of cells.get(`${i},${j}`) ?? []) if (s[0] >= b.x && s[0] <= b.x + b.w && s[1] >= b.y && s[1] <= b.y + b.h) out.push(s);
    return out;
  };
}

/**
 * The words of one comment, set out as they are drawn. A comment gives a whole paragraph and the box around it, but
 * not where the lines end. In 4,000 comments a capital is 0.48 of the height of the box around one line, the next
 * line is 1.65 capitals down, and a letter takes 0.85 of a capital along the line.
 */
export function hiddenRuns(str: string, b: Box, near?: Near): TextRun[] {
  // A line that is higher than it is wide reads upwards.
  const up = str.length > 1 && b.h > b.w * 1.3 && b.h / (str.length * b.w) > 0.3;
  const long = up ? b.h : b.w, high = up ? b.w : b.h;
  let n = 1;
  const capital = () => high / (2.1 + 1.65 * (n - 1));
  while (n < 80 && str.length * 0.85 * capital() > n * long * 1.35) n++;
  const cap = capital(), size = cap / 0.72;
  const words = str.split(' ');
  // The strokes of the letters show where the lines really are.
  const rows = n > 1 && near ? rowsOf(near(b), cap) : [];
  // Something else drawn across the note would add or hide rows, and then a guess from the size is better.
  if (rows.length > 1 && rows.length <= words.length && Math.abs(rows.length - n) <= Math.max(1, n * 0.3)) {
    const left = Math.min(...rows.map((r) => r.from));
    return fill(words, rows.map((r) => r.to - r.from), rows.map((r) => r.from > left + cap * 1.3)).map((line, i) => {
      const r = rows[i]!, len = r.to - r.from + cap * 0.5;
      return { str: line, cx: (r.from + r.to) / 2, cy: r.y, len, size, angle: 0, box: { x: r.from - cap * 0.25, y: r.y - size / 2, w: len, h: size } };
    });
  }
  let lines = [str];
  for (let most = Math.ceil(str.length / n); n > 1 && most <= str.length; most++) {
    lines = [''];
    for (const word of words) {
      const last = lines[lines.length - 1]!;
      if (last && last.length + 1 + word.length > most) lines.push(word);
      else lines[lines.length - 1] = last ? `${last} ${word}` : word;
    }
    if (lines.length <= n) break;
  }
  const longest = Math.max(...lines.map((l) => l.length)), text = long - cap * 0.56;
  return lines.map((line, i) => {
    const len = (text * line.length) / longest, along = cap * 0.28 + len / 2, across = cap * (1.05 + 1.65 * i);
    const cx = up ? b.x + across : b.x + along, cy = up ? b.y + b.h - along : b.y + across;
    const w = up ? size : len, h = up ? len : size;
    return { str: line, cx, cy, len, size, angle: up ? -Math.PI / 2 : 0, box: { x: cx - w / 2, y: cy - h / 2, w, h } };
  });
}

/** Strokes that lie level with each other. Between two lines of lettering there is a gap without any. */
function rowsOf(strokes: [number, number][], cap: number): { y: number; from: number; to: number }[] {
  const s = [...strokes].sort((a, b) => a[1] - b[1]);
  const rows: { y: number; from: number; to: number }[] = [];
  let part: [number, number][] = [];
  const end = () => {
    if (part.length >= 2) {
      const top = part[0]![1], low = part[part.length - 1]![1];
      rows.push({ y: (top + low) / 2, from: Math.min(...part.map((p) => p[0])), to: Math.max(...part.map((p) => p[0])) });
    }
    part = [];
  };
  for (const p of s) {
    if (part.length && p[1] - part[part.length - 1]![1] > cap * 0.42) end();
    part.push(p);
  }
  end();
  return rows;
}

/**
 * Shares out the words over lines of known length, so that each line is as full as it is drawn. In a numbered list
 * the lines that are not indented start with a number.
 */
export function fill(words: string[], lengths: number[], indented: boolean[] = []): string[] {
  const n = lengths.length, all = lengths.reduce((a, b) => a + b, 0) || 1;
  const letters = words.join(' ').length - (n - 1);
  const want = lengths.map((l) => (l / all) * letters);
  const number = (w: string) => /^(?:\d{1,2}|[A-Z])[.)]$/.test(w);
  const out = indented.filter((x) => !x).length, listed = words.filter(number).length;
  const list = indented.some(Boolean) && listed > 1 && Math.abs(out - listed) <= 1 + listed * 0.3;
  const off = (line: number, first: string) => (list && indented[line] === number(first) ? 500 : 0);
  // cost[i][j]: the best way to put the first j words on the first i lines.
  const cost: number[][] = [[0, ...words.map(() => Infinity)]], from: number[][] = [[]];
  for (let i = 1; i <= n; i++) {
    cost.push(Array(words.length + 1).fill(Infinity));
    from.push(Array(words.length + 1).fill(0));
    for (let j = i; j <= words.length - (n - i); j++) {
      let len = -1;
      for (let k = j - 1; k >= i - 1; k--) {
        len += words[k]!.length + 1;
        const c = cost[i - 1]![k]! + (len - want[i - 1]!) ** 2 + off(i - 1, words[k]!);
        if (c < cost[i]![j]!) { cost[i]![j] = c; from[i]![j] = k; }
        if (len > want[i - 1]! * 2 + 20) break;
      }
    }
  }
  const lines: string[] = [];
  for (let i = n, j = words.length; i > 0; i--) {
    const k = from[i]![j]!;
    lines.unshift(words.slice(k, j).join(' '));
    j = k;
  }
  return lines;
}

/** A number right above a sheet number, with an open arrow beside them, is a marker without a circle. */
export function openMarkers(tips: Tip[], runs: TextRun[]): Circle[] {
  const sheets = tips.length ? runs.filter((r) => SHEET_NUMBER.test(r.str)) : [];
  const out: Circle[] = [];
  for (const low of sheets) {
    const top = runs.find((r) => {
      if (r === low || !DETAIL_ID.test(r.str) || !sameDirection(low, r) || Math.abs(r.size - low.size) > low.size * 0.4) return false;
      const { along, up } = relative(low, r);
      return up > low.size * 0.8 && up < low.size * 1.8 && Math.abs(along) < low.size * 0.5;
    });
    if (!top) continue;
    const cx = (low.cx + top.cx) / 2, cy = (low.cy + top.cy) / 2;
    const beside = tips.some((t) => {
      const far = Math.hypot(t.x - cx, t.y - cy);
      return far > low.size * 1.1 && far < low.size * 3.4 && t.arm > low.size * 0.7 && t.arm < low.size * 3 && Math.cos(t.turn - Math.atan2(t.y - cy, t.x - cx)) > 0.94;
    });
    if (beside) out.push({ cx, cy, r: Math.max(low.len / 2, low.size) + low.size * 0.5, open: true });
  }
  return out;
}

/** Notes which circles have one level line through the middle. Hatching is slanted, and height marks have a second line. */
export function withDividers(circles: Circle[], lines: Line[]): Circle[] {
  return circles.map((c) => {
    if (c.corners || c.r < 8 || c.r > 48) return c;
    const across = lines.filter((l) => l.len > c.r * 1.8 && l.len < c.r * 4 && Math.hypot(l.x - c.cx, l.y - c.cy) < c.r * 1.1 && offLine(l, c) < c.r * 0.12);
    const first = across.find((l) => Math.abs(l.len - c.r * 2) < c.r * 0.15 && Math.hypot(l.x - c.cx, l.y - c.cy) < c.r * 0.1);
    if (!first || Math.abs(Math.sin(2 * first.turn)) > 0.1 || across.some((l) => Math.abs(Math.sin(l.turn - first.turn)) > 0.2)) return c;
    return { ...c, split: true };
  });
}

/** How far the middle of a circle is from a line. */
const offLine = (l: Line, c: Circle) => Math.abs(Math.cos(l.turn) * (c.cy - l.y) - Math.sin(l.turn) * (c.cx - l.x));

/** Divided circles with small strokes above and below the line and no text at all: markers whose lettering is drawn as lines. */
export function blankMarkers(circles: Circle[], strokes: number[], runs: TextRun[]): Circle[] {
  return circles.filter((c) => {
    if (!c.split || c.r > 36 || runs.some((r) => Math.hypot(r.cx - c.cx, r.cy - c.cy) < c.r)) return false;
    let above = 0, below = 0;
    for (let i = 0; i < strokes.length; i += 2) {
      const dx = strokes[i]! - c.cx, dy = strokes[i + 1]! - c.cy;
      if (Math.abs(dx) > c.r || Math.abs(dy) > c.r || Math.hypot(dx, dy) > c.r * 0.85 || Math.abs(dy) < c.r * 0.12) continue;
      if (dy < 0) above++;
      else below++;
    }
    return Math.min(above, below) >= 1 && above + below >= 4;
  });
}
