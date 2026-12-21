import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream, type PDFObject, type PDFPage } from 'pdf-lib';
import type { PDFPageProxy } from 'pdfjs-dist';
import type { Annotation } from '../types';
import { findImageOps, replaceRanges } from './textEditCore';
import {
  apply,
  cmOp,
  extractImageOps,
  localFit,
  localMove,
  mul,
  rectTransform,
  type ImageOpCodes,
  type Matrix,
} from './imageEditCore';
import { openPdfjs, pdfjs } from './pdfjs';
import { pageContent, toBytes } from './textEdit';

export type ImageEditAnnotation = Extract<Annotation, { type: 'imageedit' }>;

const codes = (): ImageOpCodes => {
  const o = pdfjs.OPS;
  return {
    save: o.save,
    restore: o.restore,
    transform: o.transform,
    paintFormXObjectBegin: o.paintFormXObjectBegin,
    paintFormXObjectEnd: o.paintFormXObjectEnd,
    single: [o.paintImageXObject, o.paintImageMaskXObject, o.paintInlineImageXObject, o.paintSolidColorImageMask],
    grouped: [o.paintImageXObjectRepeat, o.paintImageMaskXObjectRepeat, o.paintImageMaskXObjectGroup, o.paintInlineImageXObjectGroup],
  };
};

export interface ImageBox {
  index: number; // raw operator ordinal on the page
  x: number; // view space, PDF points at scale 1
  y: number;
  w: number;
  h: number;
}

async function scanPage(page: PDFPageProxy) {
  const list = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
  return extractImageOps(list as never, codes());
}

function viewBox(page: PDFPageProxy, ctm: Matrix) {
  const vp = page.getViewport({ scale: 1 });
  const pts = ([[0, 0], [1, 0], [0, 1], [1, 1]] as const).map(([x, y]) => {
    const [ux, uy] = apply(ctm, x, y);
    return vp.convertToViewportPoint(ux, uy);
  });
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// Images drawn directly on the page, with their view-space bounding boxes.
export async function findImages(page: PDFPageProxy): Promise<ImageBox[]> {
  const scan = await scanPage(page);
  return scan.ops
    .filter((o) => o.isImage)
    .map((o) => ({ index: o.raw, ...viewBox(page, o.ctm) }))
    .filter((b) => b.w >= 2 && b.h >= 2);
}

export const isChanged = (e: ImageEditAnnotation) =>
  e.mode !== 'keep' || [e.x - e.ox, e.y - e.oy, e.w - e.ow, e.h - e.oh].some((d) => Math.abs(d) > 0.01);

type ToUser = (vx: number, vy: number) => { x: number; y: number };

const userRect = (toUser: ToUser, x: number, y: number, w: number, h: number) => {
  const p1 = toUser(x, y);
  const p2 = toUser(x + w, y + h);
  return { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y), w: Math.abs(p2.x - p1.x), h: Math.abs(p2.y - p1.y) };
};

async function embed(doc: PDFDocument, dataUrl: string) {
  const m = /^data:(image\/\w+);base64,(.*)$/.exec(dataUrl);
  if (!m) throw new Error('Unsupported replacement image');
  const raw = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  return m[1] === 'image/png' ? doc.embedPng(raw) : doc.embedJpg(raw);
}

// "#41" escapes in a content-stream name -> the decoded name.
const decodeName = (n: string) => n.slice(1).replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

// Drops an XObject from the page's resources (on a private copy, since the
// resource dictionary may be shared with other pages).
function dropXObject(leaf: PDFPage, name: string) {
  const resources = leaf.node.Resources();
  const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  if (!resources || !xobjects) return;
  const xo = xobjects.clone();
  xo.delete(PDFName.of(decodeName(name)));
  const res = resources.clone();
  res.set(PDFName.of('XObject'), xo);
  leaf.node.set(PDFName.of('Resources'), res);
}

// pdf-lib writes every object it has ever seen, even ones nothing refers to
// any more. After removing images, delete everything unreachable from the
// document root so the old pixel data is really gone from the saved file.
export function purgeUnreferenced(doc: PDFDocument) {
  const ctx = doc.context;
  const seen = new Set<string>();
  const stack: PDFObject[] = [];
  const t = ctx.trailerInfo;
  for (const root of [t.Root, t.Info, t.Encrypt, t.ID]) if (root) stack.push(root);
  while (stack.length) {
    const obj = stack.pop()!;
    if (obj instanceof PDFRef) {
      if (seen.has(obj.tag)) continue;
      seen.add(obj.tag);
      const target = ctx.lookup(obj);
      if (target) stack.push(target);
    } else if (obj instanceof PDFDict) {
      for (const [, v] of obj.entries()) stack.push(v);
    } else if (obj instanceof PDFArray) {
      for (const v of obj.asArray()) stack.push(v);
    } else if (obj instanceof PDFStream) {
      stack.push(obj.dict);
    }
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
}

// Rewrites the page content so each edited image is moved, replaced or removed
// at its original drawing operator. Returns the ids of the edits that were
// applied; the others need the fallback (cover + redraw).
export async function applyImageEdits(
  doc: PDFDocument,
  bytes: Uint8Array,
  edits: Map<number, ImageEditAnnotation[]>,
  toUserFor: (pageIndex: number) => ToUser,
): Promise<Set<string>> {
  const done = new Set<string>();
  let purge = false;
  const task = openPdfjs(bytes);
  const pdf = await task.promise;
  try {
    for (const [pageIndex, list] of edits) {
      const page = await pdf.getPage(pageIndex + 1);
      const scan = await scanPage(page);
      const leaf = doc.getPage(pageIndex);
      const src = pageContent(doc, leaf);
      const tokens = findImageOps(src);
      if (scan.grouped || scan.rawCount !== tokens.length) continue; // can't map operators reliably

      const toUser = toUserFor(pageIndex);
      const ranges: { start: number; end: number; text: string }[] = [];
      const used = new Set<number>();
      const dropped = new Set<string>(); // XObject names no longer drawn by their original operator
      for (const e of list) {
        if (!isChanged(e)) {
          done.add(e.id);
          continue;
        }
        // Find the operator by ordinal, verifying it is where we think it is.
        const op = scan.ops.find((o) => o.raw === e.index && o.isImage);
        if (!op || used.has(op.raw)) continue;
        const box = viewBox(page, op.ctm);
        if ([box.x - e.ox, box.y - e.oy, box.w - e.ow, box.h - e.oh].some((d) => Math.abs(d) > 3)) continue;
        const tok = tokens[op.raw];
        const original = src.slice(tok.start, tok.end);

        if (e.mode === 'delete') {
          if (tok.name) dropped.add(tok.name);
          ranges.push({ start: tok.start, end: tok.end, text: '' });
        } else {
          const moved = [e.x - e.ox, e.y - e.oy, e.w - e.ow, e.h - e.oh].some((d) => Math.abs(d) > 0.01);
          const X = rectTransform(userRect(toUser, e.ox, e.oy, e.ow, e.oh), userRect(toUser, e.x, e.y, e.w, e.h));
          const L = moved ? localMove(op.ctm, X) : null;
          if (moved && !L) continue; // degenerate matrix
          const parts = ['q'];
          if (L) parts.push(cmOp(L));
          if (e.mode === 'replace') {
            if (!e.dataUrl) continue;
            const image = await embed(doc, e.dataUrl);
            if (tok.name) dropped.add(tok.name);
            const name = leaf.node.newXObject('NebImg', image.ref);
            const M = moved ? mul(op.ctm, X) : op.ctm;
            parts.push(cmOp(localFit(image.width / image.height, Math.hypot(M[0], M[1]), Math.hypot(M[2], M[3]))));
            parts.push(`${name.toString()} Do`);
          } else {
            parts.push(original);
          }
          parts.push('Q');
          ranges.push({ start: tok.start, end: tok.end, text: parts.join(' ') });
        }
        used.add(op.raw);
        done.add(e.id);
      }
      if (ranges.length) {
        const out = replaceRanges(src, ranges);
        const stillUsed = new Set(findImageOps(out).map((t) => t.name));
        for (const n of dropped) if (!stillUsed.has(n)) dropXObject(leaf, n);
        if (dropped.size) purge = true;
        leaf.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(toBytes(out))));
      }
    }
  } finally {
    await task.destroy();
  }
  if (purge) purgeUnreferenced(doc);
  return done;
}
