import type { Box, DetailTitle, PageMarks } from './types';

/**
 * The part of the sheet a detail takes up. Its title sits under the drawing, so the area runs up from
 * the title to the row above and right to the next title on the same row.
 */
export function detailArea(t: DetailTitle, all: DetailTitle[], page: Pick<PageMarks, 'width' | 'height'>): Box {
  const { width, height } = page;
  const row = height * 0.06;
  const left = Math.max(0, t.box.x - 14);
  const bottom = Math.min(height, t.box.y + t.box.h + 22);
  let right = Math.min(width, Math.max(t.box.x + t.box.w + 24, left + width * 0.42));
  let top = Math.max(0, bottom - height * 0.55);
  for (const o of all) {
    if (o === t || o.page !== t.page) continue;
    if (Math.abs(o.box.y - t.box.y) < row && o.box.x > t.box.x + 30) right = Math.min(right, o.box.x - 10);
    // Only a title in the same column ends the drawing. One further right belongs to the next column.
    const column = Math.abs(o.box.x - t.box.x) < width * 0.08 || (o.box.x < t.box.x && o.box.x + o.box.w > t.box.x + 20);
    if (column && o.box.y + o.box.h < t.box.y - 40) top = Math.max(top, o.box.y + o.box.h + 14);
  }
  return { x: left, y: top, w: Math.max(80, right - left), h: Math.max(60, bottom - top) };
}
