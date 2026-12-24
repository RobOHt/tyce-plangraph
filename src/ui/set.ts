import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { OpCodes } from '../engine/circles';
import { buildGraph } from '../engine/graph';
import { readSheetNames } from '../engine/outline';
import { readPage } from '../engine/read';
import type { PageMarks, PlanGraph } from '../engine/types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface Sample {
  id: string;
  name: string;
  pdf: string;
  graph: string;
  source: string;
  sourceUrl: string;
  /** Page to open first. */
  start: number;
}

export const SAMPLES: Sample[] = [
  {
    id: 'fema-garage',
    name: 'FEMA garage retrofit plans',
    pdf: 'sets/fema-p-1100-2b.pdf',
    graph: 'sets/fema-p-1100-2b.json',
    source: 'FEMA P-1100-2B, October 2019',
    sourceUrl: 'https://www.fema.gov/emergency-managers/risk-management/earthquake',
    start: 14,
  },
  {
    id: 'fema-crawlspace',
    name: 'FEMA crawlspace retrofit plans',
    pdf: 'sets/fema-p-1100-2a.pdf',
    graph: 'sets/fema-p-1100-2a.json',
    source: 'FEMA P-1100-2A, October 2019',
    sourceUrl: 'https://www.fema.gov/emergency-managers/risk-management/earthquake',
    start: 28,
  },
];

export interface LoadedSet {
  name: string;
  doc: PDFDocumentProxy;
  graph: PlanGraph;
  names: Record<string, string>;
  /** Milliseconds spent reading, when it was read here and now. */
  took: number | null;
  sample: Sample | null;
}

const assets = (dir: string) => new URL(dir, document.baseURI).toString();

function open(source: { url: string } | { data: Uint8Array }): Promise<PDFDocumentProxy> {
  return pdfjs.getDocument({ ...source, standardFontDataUrl: assets('pdfjs/standard_fonts/'), cMapUrl: assets('pdfjs/cmaps/'), cMapPacked: true }).promise;
}

export async function loadSample(s: Sample): Promise<LoadedSet> {
  const [doc, saved] = await Promise.all([
    open({ url: assets(s.pdf) }),
    fetch(assets(s.graph)).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${s.graph}`);
      return r.json() as Promise<{ graph: PlanGraph; names: Record<string, string> }>;
    }),
  ]);
  return { name: s.name, doc, graph: saved.graph, names: saved.names, took: null, sample: s };
}

export class NothingToRead extends Error {}

export async function readFile(file: File, onPage: (done: number, total: number) => void): Promise<LoadedSet> {
  const doc = await open({ data: new Uint8Array(await file.arrayBuffer()) });
  const t0 = performance.now();
  const pages: PageMarks[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    pages.push(await readPage(doc, i, pdfjs.OPS as unknown as OpCodes));
    onPage(i, doc.numPages);
  }
  if (pages.every((p) => p.runs.length < 5)) throw new NothingToRead();
  const graph = buildGraph(pages);
  return { name: file.name.replace(/\.pdf$/i, ''), doc, graph, names: await readSheetNames(doc), took: performance.now() - t0, sample: null };
}
