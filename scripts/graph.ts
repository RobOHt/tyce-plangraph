import { openPdf, pdfjs } from './node-pdf';
import { readPage } from '../src/engine/read';
import { buildGraph } from '../src/engine/graph';
const [path, mode = 'summary'] = process.argv.slice(2);
const doc = await openPdf(path!);
const t0 = performance.now();
const pages = [];
for (let i = 1; i <= doc.numPages; i++) pages.push(await readPage(doc, i, pdfjs.OPS as never));
const t1 = performance.now();
const g = buildGraph(pages);
const count = (s: string) => g.callouts.filter((c) => c.status === s).length;
console.log(`${path!.split('/').pop()}: ${pages.length} pages, read ${(t1 - t0).toFixed(0)}ms, graph ${(performance.now() - t1).toFixed(0)}ms, sheets numbered ${g.sheets.filter((s) => s.number).length}`);
console.log(`callouts ${g.callouts.length} (bubble ${g.callouts.filter((c) => c.kind === 'bubble').length}, text ${g.callouts.filter((c) => c.kind === 'text').length}, sheet ${g.callouts.filter((c) => c.kind === 'sheet').length}) found ${count('found')} no-detail ${count('no-detail')} no-sheet ${count('no-sheet')}; titles ${g.titles.length}`);
if (mode !== 'summary') {
  for (const s of g.sheets) {
    const ts = g.titles.filter((t) => t.page === s.page);
    const cs = g.callouts.filter((c) => c.page === s.page && (mode === 'all' || c.status !== 'found'));
    if (mode === 'bad' && !cs.length) continue;
    console.log(`p${s.page} [${s.number}] titles: ${ts.map((t) => `${t.id}=${t.name.slice(0, 28)}`).join('; ') || '-'}`);
    for (const c of cs) console.log(`     ${c.status.padEnd(9)} ${c.kind.padEnd(6)} ${c.detail ?? '*'}/${c.sheet}  "${c.printed.slice(0, 90)}"`);
  }
}
process.exit(0);
