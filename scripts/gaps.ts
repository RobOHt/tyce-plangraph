/** Lists circles with two lines of text that became neither a reference nor a title. Usage: npx vite-node scripts/gaps.ts set.pdf */
import { basename, dirname } from 'node:path';
import { buildGraph } from '../src/engine/graph';
import { readPage } from '../src/engine/read';
import { openPdf, pdfjs } from './node-pdf';

const [path] = process.argv.slice(2);
const doc = await openPdf(path!);
const pages = [];
for (let i = 1; i <= doc.numPages; i++) pages.push(await readPage(doc, i, pdfjs.OPS as never));
const graph = buildGraph(pages);
const number = new Map(graph.sheets.map((s) => [s.page, s.number ?? `page ${s.page}`]));
const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
const gaps = new Map<string, string[]>();
let all = 0;
for (const p of pages) {
  const known = [...graph.callouts.filter((c) => c.page === p.page).flatMap((c) => c.boxes), ...graph.titles.filter((t) => t.page === p.page).map((t) => t.box)];
  const done: { cx: number; cy: number }[] = [];
  for (const c of p.circles) {
    if (c.corners === 3 || c.r < 6 || c.r > 48 || done.some((d) => Math.hypot(d.cx - c.cx, d.cy - c.cy) < 3)) continue;
    const runs = p.runs.filter((r) => Math.hypot(r.cx - c.cx, r.cy - c.cy) < c.r && r.len < c.r * 2.2);
    if (runs.length < 2 || runs.length > 5 || (spread(runs.map((r) => r.cy)) < 4 && spread(runs.map((r) => r.cx)) < 4)) continue;
    done.push(c);
    all++;
    // An elevation mark has its numbers around the circle.
    const reach = c.r * 1.7;
    if (known.some((b) => b.x < c.cx + reach && b.x + b.w > c.cx - reach && b.y < c.cy + reach && b.y + b.h > c.cy - reach)) continue;
    const text = [...runs].sort((a, b) => a.cy - b.cy).map((r) => r.str).join(' over ');
    gaps.set(text, [...(gaps.get(text) ?? []), `${number.get(p.page)} (${c.cx.toFixed(0)}, ${c.cy.toFixed(0)})`]);
  }
}
const list = [...gaps].sort((a, b) => b[1].length - a[1].length);
console.log(`${basename(dirname(path!))}/${basename(path!)}: ${graph.callouts.length} references, ${all} circles with two lines, ${list.reduce((n, [, v]) => n + v.length, 0)} not explained`);
for (const [text, places] of list.slice(0, 16)) console.log(`   ${text}  x${places.length}  ${places.slice(0, 3).join(', ')}`);
process.exit(0);
