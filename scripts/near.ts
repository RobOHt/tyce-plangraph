/** Lists the paths drawn near a point, to see how a symbol is built. */
import { openPdf, pdfjs } from './node-pdf';
const [path, pageArg, xs, ys, rs] = process.argv.slice(2);
const doc = await openPdf(path!); const page = await doc.getPage(Number(pageArg)); const ops = await page.getOperatorList();
const N = Object.fromEntries(Object.entries(pdfjs.OPS).map(([k, v]) => [v, k]));
const mul = (m: number[], n: number[]) => [m[0]!*n[0]!+m[2]!*n[1]!, m[1]!*n[0]!+m[3]!*n[1]!, m[0]!*n[2]!+m[2]!*n[3]!, m[1]!*n[2]!+m[3]!*n[3]!, m[0]!*n[4]!+m[2]!*n[5]!+m[4]!, m[1]!*n[4]!+m[3]!*n[5]!+m[5]!];
let m = page.getViewport({ scale: 1 }).transform as number[]; const st: number[][] = []; const X = Number(xs), Y = Number(ys), R = Number(rs); let shown = 0;
for (let i = 0; i < ops.fnArray.length; i++) {
  const f = N[ops.fnArray[i]!], a = ops.argsArray[i];
  if (f === 'save') st.push(m); else if (f === 'restore') m = st.pop() ?? m; else if (f === 'transform') m = mul(m, a);
  else if (f === 'constructPath' && a[2]) {
    const b = a[2]; const p = [[b[0], b[1]], [b[2], b[3]]].map(([x, y]) => [m[0]!*x+m[2]!*y+m[4]!, m[1]!*x+m[3]!*y+m[5]!]);
    const cx = (p[0]![0]! + p[1]![0]!) / 2, cy = (p[0]![1]! + p[1]![1]!) / 2, w = Math.abs(p[1]![0]! - p[0]![0]!), h = Math.abs(p[1]![1]! - p[0]![1]!);
    if (Math.hypot(cx - X, cy - Y) < R && w < 80 && h < 80 && shown++ < Number(process.argv[7] ?? 14)) { const d = a[1]?.[0]; const kinds: Record<string, number> = {}; for (let j = 0; d && j < d.length;) { const o = d[j++]; kinds[o] = (kinds[o] ?? 0) + 1; j += o === 0 || o === 1 ? 2 : o === 2 ? 6 : o === 3 ? 4 : 0; } console.log(i, N[a[0]], `(${p[0]!.map(v=>v.toFixed(1))}) (${p[1]!.map(v=>v.toFixed(1))})`, 'ops', JSON.stringify(kinds)); }
  }
}
process.exit(0);
