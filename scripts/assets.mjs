/** Copies the fonts and character maps pdf.js needs next to the page. */
import { cpSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
for (const dir of ['standard_fonts', 'cmaps']) cpSync(`${root}node_modules/pdfjs-dist/${dir}`, `${root}public/pdfjs/${dir}`, { recursive: true });
