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
  /** Names the set in the browser's history, so Back can return to it. */
  key: string;
  name: string;
  doc: PDFDocumentProxy;
  graph: PlanGraph;
  names: Record<string, string>;
  /** Milliseconds spent reading, when it was read here and now. */
  took: number | null;
  sample: Sample | null;
}

const assets = (dir: string) => new URL(dir, document.baseURI).toString();

/** Opens a file. It is let go again when the request is dropped before the file could be shown. */
async function open(source: { url: string } | { data: Uint8Array }, signal: AbortSignal): Promise<PDFDocumentProxy> {
  const task = pdfjs.getDocument({
    ...source,
    standardFontDataUrl: assets('pdfjs/standard_fonts/'),
    cMapUrl: assets('pdfjs/cmaps/'),
    cMapPacked: true,
    iccUrl: assets('pdfjs/iccs/'),
    wasmUrl: assets('pdfjs/wasm/'),
  });
  signal.addEventListener('abort', () => void task.destroy(), { once: true });
  return task.promise;
}

export async function loadSample(s: Sample, signal: AbortSignal): Promise<LoadedSet> {
  const [doc, saved] = await Promise.all([
    open({ url: assets(s.pdf) }, signal),
    fetch(assets(s.graph), { signal }).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${s.graph}`);
      return r.json() as Promise<{ graph: PlanGraph; names: Record<string, string> }>;
    }),
  ]);
  return { key: s.id, name: s.name, doc, graph: saved.graph, names: saved.names, took: null, sample: s };
}

export class NothingToRead extends Error {}

export async function readFile(file: File, key: string, signal: AbortSignal, onPage: (done: number, total: number) => void): Promise<LoadedSet> {
  const data = new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const doc = await open({ data }, signal);
  const t0 = performance.now();
  const pages: PageMarks[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    pages.push(await readPage(doc, i, pdfjs.OPS as unknown as OpCodes));
    signal.throwIfAborted();
    onPage(i, doc.numPages);
  }
  if (pages.every((p) => p.runs.length < 5)) {
    void doc.loadingTask.destroy();
    throw new NothingToRead();
  }
  const graph = buildGraph(pages);
  return { key, name: file.name.replace(/\.pdf$/i, ''), doc, graph, names: await readSheetNames(doc), took: performance.now() - t0, sample: null };
}
