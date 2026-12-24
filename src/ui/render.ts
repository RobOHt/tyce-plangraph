import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { Box } from '../engine/types';

const MAX_PIXELS = 14_000_000;

/** Draws one part of a page at the given scale (canvas pixels per page point). */
export function drawRegion(doc: PDFDocumentProxy, page: number, region: Box, scale: number): { done: Promise<HTMLCanvasElement>; cancel: () => void } {
  let task: RenderTask | null = null;
  let cancelled = false;
  const s = Math.min(scale, Math.sqrt(MAX_PIXELS / Math.max(1, region.w * region.h)));
  const done = (async () => {
    const pg = await doc.getPage(page);
    if (cancelled) throw new Error('cancelled');
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(region.w * s));
    canvas.height = Math.max(1, Math.round(region.h * s));
    const viewport = pg.getViewport({ scale: s, offsetX: -region.x * s, offsetY: -region.y * s });
    task = pg.render({ canvas, viewport });
    await task.promise;
    return canvas;
  })();
  return {
    done,
    cancel: () => {
      cancelled = true;
      task?.cancel();
    },
  };
}
