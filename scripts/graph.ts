/** Prints what is found in a drawing set. Usage: npx vite-node scripts/graph.ts set.pdf [dead|all] */
import { sheetName, verdict, whyNot } from '../src/engine/explain';
import { readSet } from './read-set';

const [path, mode = 'dead'] = process.argv.slice(2);
const t0 = performance.now();
const { graph } = await readSet(path!);
const n = { found: 0, dead: 0, unsure: 0 };
for (const c of graph.callouts) n[verdict(graph, c)]++;
console.log(`${graph.sheets.length} pages, ${graph.sheets.filter((s) => s.number).length} sheet numbers, ${graph.titles.length} details, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
console.log(`${graph.callouts.length} references, ${n.dead} lead nowhere, ${n.unsure} could not be checked`);
for (const c of graph.callouts) {
  if (mode !== 'all' && c.status === 'found') continue;
  console.log(`${sheetName(graph, c.page).padEnd(9)} ${`${c.detail ?? '*'} / ${c.sheet}`.padEnd(14)} ${c.status === 'found' ? (c.target?.name ?? '') : whyNot(graph, c)}   "${c.printed.slice(0, 80)}"`);
}
process.exit(0);
