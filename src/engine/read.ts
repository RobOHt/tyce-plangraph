import type { PDFDocumentProxy } from 'pdfjs-dist';
import { readShapes, type Line, type OpCodes } from './circles';
import { readRuns } from './text';
import type { Circle, PageMarks, TextRun } from './types';

export async function readPage(doc: PDFDocumentProxy, n: number, codes: OpCodes): Promise<PageMarks> {
  const page = await doc.getPage(n);
  const { width, height } = page.getViewport({ scale: 1 });
  const [runs, { circles, paths, lines, strokes }] = await Promise.all([readRuns(page), readShapes(page, codes)]);
  page.cleanup();
  return { page: n, width, height, runs, circles, paths, blank: blankMarkers(circles, lines, strokes, runs).length };
}

/**
 * Circles with one line through the middle, small strokes above and below it, and no text at all: markers whose
 * lettering is drawn as lines. Height marks and north arrows have a second line or no strokes, and hatching is slanted.
 */
export function blankMarkers(circles: Circle[], lines: Line[], strokes: number[], runs: TextRun[]): Circle[] {
  return circles.filter((c) => {
    if (c.corners || c.r < 8 || c.r > 36 || runs.some((r) => Math.hypot(r.cx - c.cx, r.cy - c.cy) < c.r)) return false;
    const across = lines.filter((l) => Math.abs(l.len - c.r * 2) < c.r * 0.15 && Math.hypot(l.x - c.cx, l.y - c.cy) < c.r * 0.1);
    const first = across[0];
    if (!first || Math.abs(Math.sin(2 * first.turn)) > 0.1 || across.some((l) => Math.abs(Math.sin(l.turn - first.turn)) > 0.2)) return false;
    let above = 0, below = 0;
    for (let i = 0; i < strokes.length; i += 2) {
      const dx = strokes[i]! - c.cx, dy = strokes[i + 1]! - c.cy;
      if (Math.abs(dx) > c.r || Math.abs(dy) > c.r || Math.hypot(dx, dy) > c.r * 0.85) continue;
      const side = Math.cos(first.turn) * dy - Math.sin(first.turn) * dx;
      if (Math.abs(side) < c.r * 0.12) continue;
      if (side < 0) above++;
      else below++;
    }
    return Math.min(above, below) >= 1 && above + below >= 4;
  });
}
