import { openPdf, pdfjs } from './node-pdf';
const [path, pageArg] = process.argv.slice(2);
const doc = await openPdf(path!);
const page = await doc.getPage(Number(pageArg));
const t0 = performance.now();
const ops = await page.getOperatorList();
const names = Object.fromEntries(Object.entries(pdfjs.OPS).map(([k, v]) => [v, k]));
const hist: Record<string, number> = {};
ops.fnArray.forEach((f) => (hist[names[f]!] = (hist[names[f]!] ?? 0) + 1));
console.log((performance.now() - t0).toFixed(0) + 'ms', hist);
let shown = 0;
for (let i = 0; i < ops.fnArray.length && shown < 6; i++) {
  if (names[ops.fnArray[i]!] !== 'constructPath') continue;
  const a = ops.argsArray[i];
  const mm = a[2]; if (!mm) continue;
  const w = mm[2] - mm[0], h = mm[3] - mm[1];
  if (w > 8 && Math.abs(w - h) < 0.03 * w) { shown++; console.log('square path', names[a[0]], 'len', a[1]?.[0]?.length, 'bbox', Array.from(mm as number[]).map((x) => +x.toFixed(1)), 'data', Array.from((a[1]?.[0] ?? []) as number[]).slice(0, 16).map((x) => +x.toFixed(1))); }
}
process.exit(0);
