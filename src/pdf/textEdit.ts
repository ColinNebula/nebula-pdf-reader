import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, type PDFPage } from 'pdf-lib';
import type { PDFPageProxy } from 'pdfjs-dist';
import type { Annotation } from '../types';
import { openPdfjs, pdfjs } from './pdfjs';
import { alignItems, blankShowOps, extractShowOps, findShowOps, type ShowOp } from './textEditCore';

export type TextEditAnnotation = Extract<Annotation, { type: 'textedit' }>;

const OP_CODES = () => {
  const o = pdfjs.OPS;
  return {
    showText: o.showText,
    save: o.save,
    restore: o.restore,
    setFillRGBColor: o.setFillRGBColor,
    paintFormXObjectBegin: o.paintFormXObjectBegin,
    paintFormXObjectEnd: o.paintFormXObjectEnd,
  };
};

interface TextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
  fontName: string;
}

async function analyzePage(page: PDFPageProxy) {
  const tc = await page.getTextContent();
  const items = tc.items.filter((i): i is typeof i & TextItem => 'str' in i) as unknown as TextItem[];
  const list = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
  const ops = extractShowOps(list as never, OP_CODES());
  const aligned = alignItems(
    items.map((i) => i.str),
    ops,
  );
  return { items, styles: tc.styles as Record<string, { fontFamily: string; ascent?: number; descent?: number }>, ops, aligned };
}

// ------------------------------------------------------- finding text to edit

// Finds the text run at view-space point (x, y) (PDF points, scale 1) and
// describes it as a ready-to-edit annotation, or null if there is none.
export async function findTextAt(
  page: PDFPageProxy,
  x: number,
  y: number,
  id: string,
  sampleBackground: (x: number, y: number) => string,
): Promise<TextEditAnnotation | null> {
  const viewport = page.getViewport({ scale: 1 });
  const { items, styles, ops, aligned } = await analyzePage(page);

  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    if (!it.str.trim()) continue;
    const m = pdfjs.Util.transform(viewport.transform, it.transform);
    // Only horizontal, upright text can be edited in place.
    if (Math.abs(m[1]) > 0.01 || Math.abs(m[2]) > 0.01 || m[0] <= 0) continue;
    const size = Math.hypot(m[0], m[1]);
    const style = styles[it.fontName];
    const asc = style?.ascent ?? 0.8;
    const desc = style?.descent ?? -0.2;
    const bx = m[4];
    const top = m[5] - asc * size;
    const w = it.width * viewport.scale;
    const h = (asc - desc) * size;
    if (x < bx - 2 || x > bx + w + 2 || y < top - 2 || y > top + h + 2) continue;

    let name = '';
    let bold = false;
    let italic = false;
    try {
      const font = page.commonObjs.get(it.fontName) as { name?: string; bold?: boolean; italic?: boolean } | undefined;
      name = String(font?.name ?? '');
      bold = !!font?.bold;
      italic = !!font?.italic;
    } catch {
      /* font not resolved; fall back to the family hint */
    }
    const css = style?.fontFamily ?? '';
    const family: TextEditAnnotation['family'] =
      /courier|mono/i.test(name) || /monospace/.test(css)
        ? 'mono'
        : /times|georgia|garamond|minion|serif/i.test(name) && !/sans/i.test(name) || /(^|[\s,])serif/.test(css) && !/sans-serif/.test(css)
          ? 'serif'
          : 'sans';
    const range = aligned[k];
    const op: ShowOp | undefined = range ? ops[range[0]] : undefined;
    const nth = items.slice(0, k).filter((o) => o.str === it.str).length;

    return {
      id,
      type: 'textedit',
      x: bx,
      y: top,
      w,
      h,
      ox: bx,
      oy: m[5],
      size,
      color: op?.color ?? '#000000',
      family,
      bold: bold || /bold|black|heavy/i.test(name),
      italic: italic || /italic|oblique/i.test(name),
      original: it.str,
      nth,
      text: it.str,
      bg: sampleBackground(bx - 3, m[5] - size * 0.3),
    };
  }
  return null;
}

// ------------------------------------------------------------ removing text

export function pageContent(doc: PDFDocument, page: PDFPage): string {
  const c = page.node.Contents();
  if (!c) return '';
  const streams = 'asArray' in c ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
  return streams
    .map((s) => {
      const bytes = s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : (s as unknown as { getUnencodedContents(): Uint8Array }).getUnencodedContents();
      let str = '';
      for (let i = 0; i < bytes.length; i += 8192) str += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return str;
    })
    .join('\n');
}

export const toBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

// Strips the original text of each edit from the page content so it is truly
// gone from the file, not just covered. Returns the ids of edits whose
// original text was removed; the rest need to be covered instead.
export async function removeOriginals(
  doc: PDFDocument,
  bytes: Uint8Array,
  edits: Map<number, TextEditAnnotation[]>,
): Promise<Set<string>> {
  const removed = new Set<string>();
  const task = openPdfjs(bytes);
  const pdf = await task.promise;
  try {
    for (const [pageIndex, list] of edits) {
      const page = await pdf.getPage(pageIndex + 1);
      const { items, ops, aligned } = await analyzePage(page);

      const leaf = doc.getPage(pageIndex);
      const src = pageContent(doc, leaf);
      const tokens = findShowOps(src);
      // pdf.js ops <-> raw operators, one to one (excluding text inside Form XObjects).
      const rawIndex = new Map<number, number>();
      let n = 0;
      ops.forEach((o, i) => {
        if (!o.nested) rawIndex.set(i, n++);
      });
      if (n !== tokens.length) continue; // can't trust the mapping on this page

      const advances = new Map<number, number>();
      const done: string[] = [];
      for (const e of list) {
        let seen = -1;
        const k = items.findIndex((it) => it.str === e.original && ++seen === e.nth);
        const range = k >= 0 ? aligned[k] : null;
        if (!range || range.some((q) => ops[q].nested)) continue;
        for (const q of range) advances.set(rawIndex.get(q)!, ops[q].advance);
        done.push(e.id);
      }
      if (!done.length) continue;

      const out = blankShowOps(src, tokens, advances);
      leaf.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(toBytes(out))));
      done.forEach((id) => removed.add(id));
    }
  } finally {
    await task.destroy();
  }
  return removed;
}
