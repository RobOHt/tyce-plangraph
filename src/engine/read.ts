import type { PDFDocumentProxy } from 'pdfjs-dist';
import { readShapes, type OpCodes } from './circles';
import { readRuns } from './text';
import type { PageMarks } from './types';

export async function readPage(doc: PDFDocumentProxy, n: number, codes: OpCodes): Promise<PageMarks> {
  const page = await doc.getPage(n);
  const { width, height } = page.getViewport({ scale: 1 });
  const [runs, { circles, paths }] = await Promise.all([readRuns(page), readShapes(page, codes)]);
  page.cleanup();
  return { page: n, width, height, runs, circles, paths };
}
