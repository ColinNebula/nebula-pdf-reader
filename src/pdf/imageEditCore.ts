// Pure helpers for editing existing images. Like textEditCore.ts, this has no
// PDF library imports so it can be tested in Node.
//
// pdf.js tells us where each image is drawn (the current transformation
// matrix when it is painted) and in what order; we then rewrite the matching
// `Do` / inline-image operators in the raw content stream.

// PDF matrix [a b c d e f]: x' = a*x + c*y + e, y' = b*x + d*y + f.
export type Matrix = [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

// Row-vector convention: A then B (what `cm` does is mul(cm, CTM)).
export function mul(A: Matrix, B: Matrix): Matrix {
  return [
    A[0] * B[0] + A[1] * B[2],
    A[0] * B[1] + A[1] * B[3],
    A[2] * B[0] + A[3] * B[2],
    A[2] * B[1] + A[3] * B[3],
    A[4] * B[0] + A[5] * B[2] + B[4],
    A[4] * B[1] + A[5] * B[3] + B[5],
  ];
}

export function invert(M: Matrix): Matrix | null {
  const det = M[0] * M[3] - M[1] * M[2];
  if (Math.abs(det) < 1e-12) return null;
  return [
    M[3] / det,
    -M[1] / det,
    -M[2] / det,
    M[0] / det,
    (M[2] * M[5] - M[3] * M[4]) / det,
    (M[1] * M[4] - M[0] * M[5]) / det,
  ];
}

export const apply = (M: Matrix, x: number, y: number): [number, number] => [
  M[0] * x + M[2] * y + M[4],
  M[1] * x + M[3] * y + M[5],
];

export interface OpList {
  fnArray: number[];
  argsArray: unknown[];
}

export interface ImageOpCodes {
  save: number;
  restore: number;
  transform: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
  // One raw `Do` (or inline image) each:
  single: number[]; // paintImageXObject, paintImageMaskXObject, paintInlineImageXObject, paintSolidColorImageMask
  // Merged runs of several images; these break the 1:1 mapping to raw operators:
  grouped: number[];
}

export interface ImageOp {
  raw: number; // ordinal among all raw Do / inline-image operators at page level (forms included)
  isImage: boolean; // false for a Form XObject
  ctm: Matrix; // maps the unit square to page user space
  width: number; // pixel size, when pdf.js reports it
  height: number;
}

export interface ImageScan {
  ops: ImageOp[];
  // Number of raw Do/BI operators pdf.js reported (forms included); compare with the raw stream.
  rawCount: number;
  // True if pdf.js merged some image operators, so raw indices can't be trusted.
  grouped: boolean;
}

export function extractImageOps(list: OpList, op: ImageOpCodes): ImageScan {
  const ops: ImageOp[] = [];
  const stack: Matrix[] = [];
  let ctm: Matrix = IDENTITY;
  let depth = 0;
  let raw = 0;
  let grouped = false;
  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i] as ArrayLike<number> | null;
    if (depth > 0) {
      // Inside a Form XObject: not part of the page's own content stream.
      if (fn === op.paintFormXObjectBegin) depth++;
      else if (fn === op.paintFormXObjectEnd) depth--;
      return;
    }
    if (fn === op.save) stack.push(ctm);
    else if (fn === op.restore) ctm = stack.pop() ?? ctm;
    else if (fn === op.transform && args) ctm = mul(Array.from(args as ArrayLike<number>).slice(0, 6) as Matrix, ctm);
    else if (fn === op.paintFormXObjectBegin) {
      ops.push({ raw: raw++, isImage: false, ctm, width: 0, height: 0 });
      depth++;
    } else if (op.single.includes(fn)) {
      const a = list.argsArray[i] as unknown[] | null;
      ops.push({
        raw: raw++,
        isImage: true,
        ctm,
        width: typeof a?.[1] === 'number' ? (a[1] as number) : 0,
        height: typeof a?.[2] === 'number' ? (a[2] as number) : 0,
      });
    } else if (op.grouped.includes(fn)) grouped = true;
  });
  return { ops, rawCount: raw, grouped };
}

// Page-space transform that maps `from` onto `to` (both {x,y,w,h} in user space).
export function rectTransform(
  from: { x: number; y: number; w: number; h: number },
  to: { x: number; y: number; w: number; h: number },
): Matrix {
  const sx = from.w ? to.w / from.w : 1;
  const sy = from.h ? to.h / from.h : 1;
  return [sx, 0, 0, sy, to.x - from.x * sx, to.y - from.y * sy];
}

const fmt = (n: number) => String(+n.toFixed(5));
export const cmOp = (m: Matrix) => `${m.map(fmt).join(' ')} cm`;

// Local-space matrix L such that L x M = M x X (so that applying `L cm` before
// drawing at CTM M moves the image as if X were applied in page space).
export function localMove(M: Matrix, X: Matrix): Matrix | null {
  const inv = invert(M);
  return inv ? mul(mul(M, X), inv) : null;
}

// Local-space matrix that letterboxes an image of aspect `imageAspect` (w/h)
// inside a frame whose page-space size is frameW x frameH (the unit square).
export function localFit(imageAspect: number, frameW: number, frameH: number): Matrix {
  const frameAspect = frameW / frameH;
  let sx = 1;
  let sy = 1;
  if (imageAspect > frameAspect) sy = frameAspect / imageAspect;
  else sx = imageAspect / frameAspect;
  return [sx, 0, 0, sy, 0.5 - 0.5 * sx, 0.5 - 0.5 * sy];
}
