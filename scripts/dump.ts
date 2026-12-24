import { openPdf } from './node-pdf';
import { readRuns } from '../src/engine/text';
const [path, pagesArg, filter] = process.argv.slice(2);
const doc = await openPdf(path!);
const pages = pagesArg ? pagesArg.split(',').map(Number) : Array.from({ length: doc.numPages }, (_, i) => i + 1);
for (const n of pages) {
  const t0 = performance.now();
  const pg = await doc.getPage(n); const vp = pg.getViewport({ scale: 1 }); const t = { width: vp.width, height: vp.height, runs: await readRuns(pg) };
  console.log(`--- page ${n} ${t.width.toFixed(0)}x${t.height.toFixed(0)} runs=${t.runs.length} ${(performance.now() - t0).toFixed(0)}ms`);
  const re = filter ? new RegExp(filter) : null;
  for (const r of t.runs) if (!re || re.test(r.str)) console.log(`${r.cx.toFixed(0).padStart(5)},${r.cy.toFixed(0).padStart(5)} s${r.size.toFixed(1)} a${((r.angle * 180) / Math.PI).toFixed(0)} ${JSON.stringify(r.str)}`);
}
process.exit(0);
