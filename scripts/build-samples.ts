/** Reads the sample sets with the same code the page uses and saves the result, so the page opens at once. */
import { copyFileSync, cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { openPdf, pdfjs } from './node-pdf';
import { buildGraph } from '../src/engine/graph';
import { readSheetNames } from '../src/engine/outline';
import { readPage } from '../src/engine/read';

const root = new URL('..', import.meta.url).pathname;
const sets = `${process.env.HOME}/Documents/plan-sets`;
mkdirSync(`${root}public/sets`, { recursive: true });
for (const [from, to] of [
  [`${sets}/fema-p1100-2a-crawlspace/fema_p-1100-2a_crawlspace_plan-set.pdf`, 'fema-p-1100-2a'],
  [`${sets}/fema-p1100-2b-garage/fema_p-1100-2b_garage_plan-set.pdf`, 'fema-p-1100-2b'],
] as const) {
  copyFileSync(from, `${root}public/sets/${to}.pdf`);
}
export async function readSet(path: string) {
  const doc = await openPdf(path);
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await readPage(doc, i, pdfjs.OPS as never));
  const round = (_: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v);
  return JSON.stringify({ graph: buildGraph(pages), names: await readSheetNames(doc) }, round);
}
for (const id of ['fema-p-1100-2a', 'fema-p-1100-2b']) {
  const json = await readSet(`${root}public/sets/${id}.pdf`);
  writeFileSync(`${root}public/sets/${id}.json`, json);
  console.log(id, (json.length / 1024).toFixed(0) + ' KB');
}
const pj = `${root}node_modules/pdfjs-dist`;
cpSync(`${pj}/standard_fonts`, `${root}public/pdfjs/standard_fonts`, { recursive: true });
cpSync(`${pj}/cmaps`, `${root}public/pdfjs/cmaps`, { recursive: true });
process.exit(0);
