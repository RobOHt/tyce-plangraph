import type { PageMarks, Sheet, TextRun } from './types';

/** "A-501", "S101", "S3.1b", "D2", "AG-02", "S3.1-1.0", "A2-312". One to three letters, then digits. */
export const SHEET_PATTERN = String.raw`[A-Z]{1,3}-?\d{1,4}(?:\.\d{1,2})?(?:-\d{1,3}(?:\.\d{1,2})?)?[A-Za-z]?`;
export const SHEET_NUMBER = new RegExp(`^${SHEET_PATTERN}$`);

/** The same sheet is often printed as "S-101" in the title block and "S101" in a callout. */
export function sheetKey(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '');
}

interface Candidate {
  run: TextRun;
  text: string;
  nx: number;
  ny: number;
}

/**
 * A title block prints the sheet number in the same spot on every sheet, in large type, with a
 * different value each time. So look for the spot where that holds, and read it on every page.
 */
export function readSheets(pages: PageMarks[]): Sheet[] {
  const perPage: Candidate[][] = pages.map((p) =>
    p.runs
      .filter((r) => SHEET_NUMBER.test(r.str))
      .map((run) => ({ run, text: run.str, nx: run.cx / p.width, ny: run.cy / p.height })),
  );

  const near = (a: Candidate, nx: number, ny: number) => Math.abs(a.nx - nx) < 0.035 && Math.abs(a.ny - ny) < 0.035;
  let best: { nx: number; ny: number; score: number; size: number } | null = null;

  for (const cands of perPage) {
    for (const c of cands) {
      const values = new Set<string>();
      let pagesHit = 0;
      let relSize = 0;
      for (let i = 0; i < pages.length; i++) {
        let top: Candidate | null = null;
        for (const o of perPage[i]!) if (near(o, c.nx, c.ny) && (!top || o.run.size > top.run.size)) top = o;
        if (!top) continue;
        pagesHit++;
        values.add(sheetKey(top.text));
        relSize += top.run.size / pages[i]!.height;
      }
      // Title blocks sit along the right or bottom edge.
      const edge = Math.max(c.nx, c.ny);
      const score = values.size * (relSize / pagesHit) * (edge > 0.8 ? 1 : 0.25) * (values.size / pagesHit);
      if (!best || score > best.score) best = { nx: c.nx, ny: c.ny, score, size: c.run.size };
    }
  }

  return pages.map((p, i) => {
    let number: string | null = null;
    if (best) {
      let top: Candidate | null = null;
      for (const o of perPage[i]!) if (near(o, best.nx, best.ny) && (!top || o.run.size > top.run.size)) top = o;
      if (top) number = top.text;
      // A cover or an example sheet can carry an odd number in the same spot, such as "01" or "S4ex".
      else {
        const spot = best;
        const odd = p.runs
          .filter((r) => /^[A-Z\d][A-Z\d.-]{0,6}$/i.test(r.str) && /\d/.test(r.str) && r.size > spot.size * 0.7 && Math.abs(r.cx / p.width - spot.nx) < 0.035 && Math.abs(r.cy / p.height - spot.ny) < 0.035)
          .sort((a, b) => b.size - a.size)[0];
        if (odd) number = odd.str;
      }
    }
    return { page: p.page, number, width: p.width, height: p.height };
  });
}

/** Letters become "A" and digits become "9", so "S-501" and "E101" both read "A999". */
export function shapeOf(key: string): string {
  return key.replace(/[A-Z]/g, 'A').replace(/\d/g, '9');
}

export class SheetIndex {
  private byKey = new Map<string, number>();
  private family = new Map<string, number>();
  private shapes = new Set<string>();
  private prefixes = new Set<string>();
  private numbers = new Map<number, string>();

  constructor(sheets: Sheet[]) {
    for (const s of sheets) {
      if (!s.number) continue;
      const key = sheetKey(s.number);
      if (!this.byKey.has(key)) this.byKey.set(key, s.page);
      const parent = s.number.replace(/^([A-Za-z]{1,3}-?\d[\d.]*)-\d.*$/, '$1');
      if (parent !== s.number && !this.family.has(sheetKey(parent))) this.family.set(sheetKey(parent), s.page);
      this.shapes.add(shapeOf(key));
      this.prefixes.add(key.replace(/\d.*$/, ''));
      this.numbers.set(s.page, key);
    }
  }

  pageOf(raw: string): number | undefined {
    const key = sheetKey(raw);
    const page = this.byKey.get(key);
    if (page !== undefined) return page;
    // "Sheet S3.1" stands for the family S3.1-1.0, S3.1-1.2 and so on.
    for (const [k, v] of this.family) if (k === key) return v;
    return undefined;
  }

  keyOfPage(page: number): string | undefined {
    return this.numbers.get(page);
  }

  /** True when some sheet in this set starts with the same letters. */
  sharesLetters(raw: string): boolean {
    return this.prefixes.has(sheetKey(raw).replace(/\d.*$/, ''));
  }

  /** True for a sheet in this set, or a number written the way this set writes its sheet numbers. */
  looksLikeSheet(raw: string): boolean {
    const key = sheetKey(raw);
    if (this.byKey.has(key)) return true;
    // "A-603" can hardly be anything else, even in a set that numbers its sheets "A1-603".
    if (/^[A-Z]{1,2}-\d{3,4}[A-Z]?$/.test(raw) && this.sharesLetters(raw)) return true;
    return this.shapes.has(shapeOf(key)) && (this.prefixes.has(key.replace(/\d.*$/, '')) || DISCIPLINES.has(key.replace(/\d.*$/, '')));
  }
}

/** Discipline letters from the US National CAD Standard, plus the common two-letter forms. */
const DISCIPLINES = new Set([
  'G', 'H', 'V', 'B', 'C', 'L', 'S', 'A', 'I', 'Q', 'F', 'P', 'D', 'M', 'E', 'W', 'T', 'R', 'X', 'Z', 'O',
  'AD', 'AS', 'AE', 'AI', 'AF', 'AG', 'SB', 'SF', 'SS', 'SD', 'CD', 'CG', 'CS', 'CU', 'CP', 'LP', 'LS', 'LI',
  'ME', 'MH', 'MP', 'MD', 'MS', 'PL', 'PP', 'PD', 'EL', 'EP', 'EG', 'ED', 'ES', 'EY', 'FA', 'FX', 'FP', 'TN', 'TC', 'TS', 'GI', 'GC',
]);
