import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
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
}

export const SAMPLES: Sample[] = [
  {
    id: 'fema-garage',
    name: 'FEMA garage retrofit',
    pdf: 'sets/fema-p-1100-2b.pdf',
    graph: 'sets/fema-p-1100-2b.json',
    source: 'FEMA P-1100-2B, October 2019',
    sourceUrl: 'https://www.fema.gov/sites/default/files/2020-08/fema_seismic-retrofit-family-dwellings-garage_p-1100-2b.pdf',
  },
  {
    id: 'living-light',
    name: 'Living Light house',
    pdf: 'sets/living-light.pdf',
    graph: 'sets/living-light.json',
    source: 'University of Tennessee, U.S. Department of Energy Solar Decathlon 2011',
    sourceUrl: 'https://web.archive.org/web/20111017194311/http://www.solardecathlon.gov/past/2011/pdfs/tenn_cd.pdf',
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
