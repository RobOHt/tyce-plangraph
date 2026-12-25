/** Copies what pdf.js loads by address next to the page: fonts, character maps, colour profiles and image decoders. */
import { cpSync, rmSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
rmSync(`${root}public/pdfjs`, { recursive: true, force: true });
for (const dir of ['standard_fonts', 'cmaps', 'iccs', 'wasm']) {
  // The script engine is for forms with code in them, which this page never runs.
  cpSync(`${root}node_modules/pdfjs-dist/${dir}`, `${root}public/pdfjs/${dir}`, { recursive: true, filter: (from) => !/quickjs/i.test(from) });
}
