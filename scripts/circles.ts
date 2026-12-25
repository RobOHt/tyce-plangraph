import { openPdf, pdfjs } from './node-pdf';
import { readShapes } from '../src/engine/circles';
import { readRuns } from '../src/engine/text';
const [path, pagesArg] = process.argv.slice(2);
const doc = await openPdf(path!);
for (const n of pagesArg!.split(',').map(Number)) {
  const page = await doc.getPage(n);
  const text = { runs: await readRuns(page) };
  const t0 = performance.now();
  const { circles: cs } = await readShapes(page, pdfjs.OPS as never);
  console.log(`page ${n}: ${cs.length} circles in ${(performance.now() - t0).toFixed(0)}ms`);
  for (const c of cs) {
    const inside = text.runs.filter((r) => Math.hypot(r.cx - c.cx, r.cy - c.cy) < c.r * 1.02).map((r) => r.str);
    if (inside.length) console.log(`   (${c.cx.toFixed(0)},${c.cy.toFixed(0)}) r=${c.r.toFixed(1)} ${JSON.stringify(inside)}`);
  }
}
process.exit(0);
