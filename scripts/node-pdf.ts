import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist';

export async function openPdf(path: string): Promise<PDFDocumentProxy> {
  const data = new Uint8Array(readFileSync(path));
  const base = new URL('../node_modules/pdfjs-dist/', import.meta.url).pathname;
  return pdfjs.getDocument({
    data,
    verbosity: 0,
    standardFontDataUrl: `${base}standard_fonts/`,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    iccUrl: `${base}iccs/`,
    wasmUrl: `${base}wasm/`,
  }).promise as unknown as Promise<PDFDocumentProxy>;
}
export { pdfjs };
