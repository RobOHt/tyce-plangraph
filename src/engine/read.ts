import type { PDFDocumentProxy } from 'pdfjs-dist';
import { readCircles, type OpCodes } from './circles';
import { readRuns } from './text';
import type { PageMarks } from './types';

export async function readPage(doc: PDFDocumentProxy, n: number, codes: OpCodes): Promise<PageMarks> {
  const page = await doc.getPage(n);
  const { width, height } = page.getViewport({ scale: 1 });
  const [runs, circles] = await Promise.all([readRuns(page), readCircles(page, codes)]);
  page.cleanup();
  return { page: n, width, height, runs, circles };
}
