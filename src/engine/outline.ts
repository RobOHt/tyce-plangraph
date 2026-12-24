import type { PDFDocumentProxy } from 'pdfjs-dist';
import { SHEET_PATTERN, sheetKey } from './sheets';

/** Sheet names from the file's bookmarks, such as "D8 - Structural Details", keyed by sheet number. */
export async function readSheetNames(doc: PDFDocumentProxy): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const re = new RegExp(String.raw`^\s*(${SHEET_PATTERN})\s*(?:[-–—:.]\s*|\s+)(\S.*)$`);
  const walk = (items: { title: string; items: unknown[] }[]) => {
    for (const it of items) {
      const m = re.exec(it.title.replace(/\s+/g, ' '));
      if (m && !(sheetKey(m[1]!) in out)) out[sheetKey(m[1]!)] = m[2]!.trim();
      walk(it.items as typeof items);
    }
  };
  walk(((await doc.getOutline()) ?? []) as { title: string; items: unknown[] }[]);
  return out;
}
