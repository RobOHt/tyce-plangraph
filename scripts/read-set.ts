/** Reads a drawing set from disk with the same code the page runs. */
import { buildGraph } from '../src/engine/graph';
import { readSheetNames } from '../src/engine/outline';
import { readPage } from '../src/engine/read';
import type { PlanGraph } from '../src/engine/types';
import { openPdf, pdfjs } from './node-pdf';

export async function readSet(path: string): Promise<{ graph: PlanGraph; names: Record<string, string> }> {
  const doc = await openPdf(path);
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await readPage(doc, i, pdfjs.OPS as never));
  const out = { graph: buildGraph(pages), names: await readSheetNames(doc) };
  await doc.loadingTask.destroy();
  return out;
}

/** Positions to a tenth of a point are plenty and keep the saved files small. */
export const pack = (v: unknown) => JSON.stringify(v, (_, x: unknown) => (typeof x === 'number' ? Math.round(x * 10) / 10 : x));
