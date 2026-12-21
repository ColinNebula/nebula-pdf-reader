import {
  BlendMode,
  LineCapStyle,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFFont,
  PDFOptionList,
  PDFPage,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';
import type { Annotation, AnnotationMap } from '../types';
import { removeOriginals, type TextEditAnnotation } from './textEdit';
import { applyImageEdits, isChanged, type ImageEditAnnotation } from './imageEdit';

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false });

// ---------------------------------------------------------------- geometry

function hexToRgb(hex: string) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

// Maps the page as displayed (view space, top-left origin, after rotation)
// to PDF user space.
function pageGeom(page: PDFPage) {
  const box = page.getCropBox();
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  const swap = r === 90 || r === 270;
  const vw = swap ? box.height : box.width;
  const vh = swap ? box.width : box.height;
  const toUser = (vx: number, vy: number) => {
    switch (r) {
      case 0:
        return { x: box.x + vx, y: box.y + box.height - vy };
      case 90:
        return { x: box.x + vy, y: box.y + vx };
      case 180:
        return { x: box.x + box.width - vx, y: box.y + vy };
      default:
        return { x: box.x + box.width - vy, y: box.y + box.height - vx };
    }
  };
  return { r, vw, vh, toUser };
}

type Geom = ReturnType<typeof pageGeom>;

// ------------------------------------------------------------------ text

function sanitize(font: PDFFont, text: string) {
  const set = new Set(font.getCharacterSet());
  return [...text.replace(/\t/g, '  ')].map((c) => (set.has(c.codePointAt(0)!) ? c : '?')).join('');
}

function wrapText(text: string, font: PDFFont, size: number, maxW: number) {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (!line || font.widthOfTextAtSize(next, size) <= maxW) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

// Text-box layout shared with the overlay renderer (CSS line-height 1.2).
export const TEXT_PAD = 2;
export const LINE_HEIGHT = 1.2;
const BASELINE = 0.9465;

// Draws one line of text whose baseline starts at view point (vx, vy),
// rotated `angle` degrees counter-clockwise on screen.
function drawViewText(
  page: PDFPage,
  g: Geom,
  font: PDFFont,
  text: string,
  vx: number,
  vy: number,
  size: number,
  color: ReturnType<typeof rgb>,
  opacity = 1,
  angle = 0,
) {
  const p = g.toUser(vx, vy);
  page.drawText(text, { x: p.x, y: p.y, size, font, color, opacity, rotate: degrees(g.r + angle) });
}

// -------------------------------------------------------------- annotations

const FONT_NAMES = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
};

export async function bakeAnnotations(
  bytes: Uint8Array,
  annotations: AnnotationMap,
  onWarn: (message: string) => void = () => {},
) {
  const doc = await load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();

  const fonts = new Map<string, PDFFont>();
  const fontFor = async (e: TextEditAnnotation) => {
    const name = FONT_NAMES[e.family][(e.bold ? 1 : 0) + (e.italic ? 2 : 0)];
    if (!fonts.has(name)) fonts.set(name, await doc.embedFont(name));
    return fonts.get(name)!;
  };

  // Strip the original text of edited runs from the page content first.
  const edits = new Map<number, TextEditAnnotation[]>();
  for (const [key, list] of Object.entries(annotations)) {
    const t = list.filter((a): a is TextEditAnnotation => a.type === 'textedit');
    if (t.length) edits.set(Number(key), t);
  }
  const removed = edits.size ? await removeOriginals(doc, bytes, edits) : new Set<string>();
  const covered = [...edits.values()].flat().filter((e) => !removed.has(e.id)).length;
  if (covered) {
    onWarn(
      `${covered} edited text run(s) could not be removed from the page and were covered with a background-coloured box instead; the original text is still in the file underneath.`,
    );
  }

  // Move / replace / remove existing images in the page content.
  const imageEdits = new Map<number, ImageEditAnnotation[]>();
  for (const [key, list] of Object.entries(annotations)) {
    const t = list.filter((a): a is ImageEditAnnotation => a.type === 'imageedit');
    if (t.length) imageEdits.set(Number(key), t);
  }
  const imagesDone = imageEdits.size
    ? await applyImageEdits(doc, bytes, imageEdits, (i) => pageGeom(pages[i]).toUser)
    : new Set<string>();
  const imageFallbacks = [...imageEdits.values()].flat().filter((e) => !imagesDone.has(e.id)).length;
  if (imageFallbacks) {
    onWarn(
      `${imageFallbacks} edited image(s) could not be changed in place and were covered and redrawn instead; the original image data is still in the file underneath.`,
    );
  }

  for (const [key, list] of Object.entries(annotations)) {
    const page = pages[Number(key)];
    if (!page) continue;
    const g = pageGeom(page);
    for (const a of list) {
      if (a.type === 'imageedit') {
        if (!imagesDone.has(a.id) && isChanged(a)) await drawImageEditFallback(doc, page, g, font, a);
      } else if (a.type === 'textedit') {
        if (!removed.has(a.id)) {
          const p1 = g.toUser(a.x - 1, a.y - 1);
          const p2 = g.toUser(a.x + a.w + 1, a.y + a.h + 1);
          page.drawRectangle({
            x: Math.min(p1.x, p2.x),
            y: Math.min(p1.y, p2.y),
            width: Math.abs(p2.x - p1.x),
            height: Math.abs(p2.y - p1.y),
            color: hexToRgb(a.bg),
          });
        }
        if (a.text.trim()) {
          const f = await fontFor(a);
          drawViewText(page, g, f, sanitize(f, a.text), a.ox, a.oy, a.size, hexToRgb(a.color));
        }
      } else await drawAnnotation(doc, page, g, font, a);
    }
  }
  return doc.save();
}

// Used when an image can't be changed in its content stream: cover the old
// spot and draw the (moved or replacement) image on top.
async function drawImageEditFallback(doc: PDFDocument, page: PDFPage, g: Geom, font: PDFFont, e: ImageEditAnnotation) {
  const p1 = g.toUser(e.ox - 0.5, e.oy - 0.5);
  const p2 = g.toUser(e.ox + e.ow + 0.5, e.oy + e.oh + 0.5);
  page.drawRectangle({
    x: Math.min(p1.x, p2.x),
    y: Math.min(p1.y, p2.y),
    width: Math.abs(p2.x - p1.x),
    height: Math.abs(p2.y - p1.y),
    color: hexToRgb(e.bg),
  });
  if (e.mode === 'delete') return;
  let { x, y, w, h } = e;
  let dataUrl = e.crop;
  if (e.mode === 'replace' && e.dataUrl) {
    dataUrl = e.dataUrl;
    // Letterbox the replacement inside the frame.
    const frame = w / h;
    if (e.aspect > frame) {
      const nh = w / e.aspect;
      y += (h - nh) / 2;
      h = nh;
    } else {
      const nw = h * e.aspect;
      x += (w - nw) / 2;
      w = nw;
    }
  }
  await drawAnnotation(doc, page, g, font, { id: e.id, type: 'image', x, y, w, h, dataUrl });
}

async function drawAnnotation(
  doc: PDFDocument,
  page: PDFPage,
  g: Geom,
  font: PDFFont,
  a: Annotation,
) {
  const rectArgs = (x: number, y: number, w: number, h: number) => {
    const p1 = g.toUser(x, y);
    const p2 = g.toUser(x + w, y + h);
    return {
      x: Math.min(p1.x, p2.x),
      y: Math.min(p1.y, p2.y),
      width: Math.abs(p2.x - p1.x),
      height: Math.abs(p2.y - p1.y),
    };
  };
  const line = (x1: number, y1: number, x2: number, y2: number, color: string, width: number) =>
    page.drawLine({
      start: g.toUser(x1, y1),
      end: g.toUser(x2, y2),
      thickness: width,
      color: hexToRgb(color),
      lineCap: LineCapStyle.Round,
    });

  switch (a.type) {
    case 'highlight':
      page.drawRectangle({
        ...rectArgs(a.x, a.y, a.w, a.h),
        color: hexToRgb(a.color),
        blendMode: BlendMode.Multiply,
      });
      break;
    case 'rect':
      page.drawRectangle({
        ...rectArgs(a.x, a.y, a.w, a.h),
        borderColor: hexToRgb(a.color),
        borderWidth: a.width,
        color: a.fill ? hexToRgb(a.fill) : undefined,
      });
      break;
    case 'ellipse': {
      const c = g.toUser(a.x + a.w / 2, a.y + a.h / 2);
      const swap = g.r === 90 || g.r === 270;
      page.drawEllipse({
        x: c.x,
        y: c.y,
        xScale: (swap ? a.h : a.w) / 2,
        yScale: (swap ? a.w : a.h) / 2,
        borderColor: hexToRgb(a.color),
        borderWidth: a.width,
        color: a.fill ? hexToRgb(a.fill) : undefined,
      });
      break;
    }
    case 'line':
    case 'arrow': {
      line(a.x1, a.y1, a.x2, a.y2, a.color, a.width);
      if (a.type === 'arrow') {
        const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
        const len = 8 + a.width * 2;
        for (const side of [-1, 1]) {
          const t = ang + Math.PI + (side * Math.PI) / 7;
          line(a.x2, a.y2, a.x2 + Math.cos(t) * len, a.y2 + Math.sin(t) * len, a.color, a.width);
        }
      }
      break;
    }
    case 'draw':
      for (let i = 1; i < a.points.length; i++) {
        const [x1, y1] = a.points[i - 1];
        const [x2, y2] = a.points[i];
        line(x1, y1, x2, y2, a.color, a.width);
      }
      break;
    case 'text': {
      if (a.bg) page.drawRectangle({ ...rectArgs(a.x, a.y, a.w, a.h), color: hexToRgb(a.bg) });
      const lines = wrapText(sanitize(font, a.text), font, a.size, a.w - TEXT_PAD * 2);
      const color = hexToRgb(a.color);
      lines.forEach((l, i) => {
        if (!l) return;
        const vy = a.y + TEXT_PAD + (BASELINE + i * LINE_HEIGHT) * a.size;
        drawViewText(page, g, font, l, a.x + TEXT_PAD, vy, a.size, color);
      });
      break;
    }
    case 'image': {
      const m = /^data:(image\/\w+);base64,(.*)$/.exec(a.dataUrl);
      if (!m) break;
      const raw = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
      const img = m[1] === 'image/png' ? await doc.embedPng(raw) : await doc.embedJpg(raw);
      // Anchor at the image's bottom-left corner as displayed.
      const p = g.toUser(a.x, a.y + a.h);
      page.drawImage(img, { x: p.x, y: p.y, width: a.w, height: a.h, rotate: degrees(g.r) });
      break;
    }
    case 'redact':
    case 'textedit':
    case 'imageedit':
      break; // handled elsewhere (applyRedactions / bakeAnnotations)
  }
}

// --------------------------------------------------------------- page ops

// map[newIndex] = old index, or null for pages that did not exist before.
export interface PageOp {
  bytes: Uint8Array;
  map: (number | null)[];
}

export async function pageCount(bytes: Uint8Array) {
  return (await load(bytes)).getPageCount();
}

export async function rotatePages(bytes: Uint8Array, indices: number[], delta: number) {
  const doc = await load(bytes);
  const pages = doc.getPages();
  for (const i of indices) {
    const cur = pages[i].getRotation().angle;
    pages[i].setRotation(degrees((((cur + delta) % 360) + 360) % 360));
  }
  return doc.save();
}

export async function deletePages(bytes: Uint8Array, indices: number[]): Promise<PageOp> {
  const doc = await load(bytes);
  const n = doc.getPageCount();
  const drop = new Set(indices);
  if (drop.size >= n) throw new Error('A PDF needs at least one page.');
  [...drop].sort((a, b) => b - a).forEach((i) => doc.removePage(i));
  const map = Array.from({ length: n }, (_, i) => i).filter((i) => !drop.has(i));
  return { bytes: await doc.save(), map };
}

// Moves the pages in `indices` so they sit before original page `to`.
export async function movePages(bytes: Uint8Array, indices: number[], to: number): Promise<PageOp> {
  const doc = await load(bytes);
  const pages = doc.getPages();
  const n = pages.length;
  const moving = new Set(indices);
  const sorted = [...moving].sort((a, b) => a - b);
  const rest = Array.from({ length: n }, (_, i) => i).filter((i) => !moving.has(i));
  const at = rest.filter((i) => i < to).length;
  const map = [...rest.slice(0, at), ...sorted, ...rest.slice(at)];
  for (let i = n - 1; i >= 0; i--) doc.removePage(i);
  map.forEach((old) => doc.addPage(pages[old]));
  return { bytes: await doc.save(), map };
}

export async function duplicatePages(bytes: Uint8Array, indices: number[]): Promise<PageOp> {
  const doc = await load(bytes);
  const n = doc.getPageCount();
  const sorted = [...new Set(indices)].sort((a, b) => b - a);
  for (const i of sorted) {
    const [copy] = await doc.copyPages(doc, [i]);
    doc.insertPage(i + 1, copy);
  }
  const dup = new Set(indices);
  const map: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    map.push(i);
    if (dup.has(i)) map.push(null);
  }
  return { bytes: await doc.save(), map };
}

export async function insertBlankPage(bytes: Uint8Array, after: number): Promise<PageOp> {
  const doc = await load(bytes);
  const n = doc.getPageCount();
  const ref = doc.getPage(Math.min(after, n - 1));
  const g = pageGeom(ref);
  doc.insertPage(after + 1, [g.vw, g.vh]);
  const map: (number | null)[] = Array.from({ length: n }, (_, i) => i);
  map.splice(after + 1, 0, null);
  return { bytes: await doc.save(), map };
}

export async function mergePdf(bytes: Uint8Array, other: Uint8Array, at: number): Promise<PageOp> {
  const doc = await load(bytes);
  const src = await load(other);
  const n = doc.getPageCount();
  const copied = await doc.copyPages(src, src.getPageIndices());
  copied.forEach((p, i) => doc.insertPage(at + i, p));
  const map: (number | null)[] = Array.from({ length: n }, (_, i) => i);
  map.splice(at, 0, ...copied.map(() => null));
  return { bytes: await doc.save(), map };
}

export async function extractPages(bytes: Uint8Array, indices: number[]) {
  const doc = await load(bytes);
  const out = await PDFDocument.create();
  const copied = await out.copyPages(doc, [...indices].sort((a, b) => a - b));
  copied.forEach((p) => out.addPage(p));
  return out.save();
}

// ------------------------------------------------------------ stamping

export interface WatermarkOptions {
  text: string;
  size: number;
  color: string;
  opacity: number;
  angle: number;
}

export async function addWatermark(bytes: Uint8Array, o: WatermarkOptions) {
  const doc = await load(bytes);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const text = sanitize(font, o.text);
  const width = font.widthOfTextAtSize(text, o.size);
  const th = (o.angle * Math.PI) / 180;
  for (const page of doc.getPages()) {
    const g = pageGeom(page);
    // Centre the text on the page along its (rotated) baseline.
    const dx = Math.cos(th);
    const dy = -Math.sin(th);
    const vx = g.vw / 2 - (width / 2) * dx + 0.35 * o.size * -dy;
    const vy = g.vh / 2 - (width / 2) * dy + 0.35 * o.size * dx;
    drawViewText(page, g, font, text, vx, vy, o.size, hexToRgb(o.color), o.opacity, o.angle);
  }
  return doc.save();
}

export interface PageNumberOptions {
  format: string; // {n} and {total} are substituted
  size: number;
  color: string;
  position: 'left' | 'center' | 'right';
  vertical: 'top' | 'bottom';
  start: number;
}

export async function addPageNumbers(bytes: Uint8Array, o: PageNumberOptions) {
  const doc = await load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const margin = 28;
  pages.forEach((page, i) => {
    const g = pageGeom(page);
    const label = sanitize(
      font,
      o.format.replace('{n}', String(i + o.start)).replace('{total}', String(pages.length + o.start - 1)),
    );
    const w = font.widthOfTextAtSize(label, o.size);
    const vx = o.position === 'left' ? margin : o.position === 'right' ? g.vw - margin - w : (g.vw - w) / 2;
    const vy = o.vertical === 'top' ? margin + o.size : g.vh - margin;
    drawViewText(page, g, font, label, vx, vy, o.size, hexToRgb(o.color));
  });
  return doc.save();
}

// ------------------------------------------------------------- redaction

// Replaces each listed page with its rasterized image, then rebuilds the file
// from scratch so the original page content does not linger as orphaned
// objects (pdf-lib never garbage-collects them on save).
export async function replacePagesWithImages(bytes: Uint8Array, images: Map<number, Uint8Array>) {
  const doc = await load(bytes);
  for (const [index, png] of images) {
    const old = doc.getPage(index);
    const g = pageGeom(old);
    const img = await doc.embedPng(png);
    const page = doc.insertPage(index, [g.vw, g.vh]);
    page.drawImage(img, { x: 0, y: 0, width: g.vw, height: g.vh });
    doc.removePage(index + 1);
  }
  const clean = await PDFDocument.create();
  const copied = await clean.copyPages(doc, doc.getPageIndices());
  copied.forEach((p) => clean.addPage(p));
  return clean.save();
}

// ----------------------------------------------------------------- forms

export interface FormFieldInfo {
  name: string;
  kind: 'text' | 'checkbox' | 'dropdown' | 'radio' | 'list';
  value: string | boolean;
  options: string[];
  readOnly: boolean;
}

export type FormValues = Record<string, string | boolean>;

export async function readFormFields(bytes: Uint8Array): Promise<FormFieldInfo[]> {
  const doc = await load(bytes);
  const out: FormFieldInfo[] = [];
  for (const f of doc.getForm().getFields()) {
    const base = { name: f.getName(), readOnly: f.isReadOnly(), options: [] as string[] };
    if (f instanceof PDFTextField) out.push({ ...base, kind: 'text', value: f.getText() ?? '' });
    else if (f instanceof PDFCheckBox) out.push({ ...base, kind: 'checkbox', value: f.isChecked() });
    else if (f instanceof PDFDropdown)
      out.push({ ...base, kind: 'dropdown', options: f.getOptions(), value: f.getSelected()[0] ?? '' });
    else if (f instanceof PDFRadioGroup)
      out.push({ ...base, kind: 'radio', options: f.getOptions(), value: f.getSelected() ?? '' });
    else if (f instanceof PDFOptionList)
      out.push({ ...base, kind: 'list', options: f.getOptions(), value: f.getSelected()[0] ?? '' });
  }
  return out;
}

export async function fillFormFields(bytes: Uint8Array, values: FormValues) {
  const doc = await load(bytes);
  const form = doc.getForm();
  for (const [name, value] of Object.entries(values)) {
    const f = form.getFieldMaybe(name);
    if (!f) continue;
    if (f instanceof PDFTextField) f.setText(String(value));
    else if (f instanceof PDFCheckBox) (value ? f.check() : f.uncheck());
    else if (f instanceof PDFDropdown || f instanceof PDFRadioGroup || f instanceof PDFOptionList) {
      if (value) f.select(String(value));
    }
  }
  return doc.save();
}
