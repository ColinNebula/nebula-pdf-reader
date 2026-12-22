import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjs };
export type { PDFDocumentProxy };

// pdf.js transfers the buffer to its worker, so always hand it a copy.
export function openPdfjs(bytes: Uint8Array) {
  // fontExtraProperties exposes real font names, used to pick bold/italic/serif for text edits.
  return pdfjs.getDocument({ data: bytes.slice(), fontExtraProperties: true });
}

export interface PageSize {
  w: number;
  h: number;
}

export async function readPageSizes(doc: PDFDocumentProxy): Promise<PageSize[]> {
  const sizes: PageSize[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    sizes.push({ w: vp.width, h: vp.height });
  }
  return sizes;
}

// Rasterize pages (used for redaction). `paint` can draw on top of the
// rendered page; its `factor` converts scale-1 view coordinates to pixels.
export async function rasterizePages(
  bytes: Uint8Array,
  indices: number[],
  paint: (ctx: CanvasRenderingContext2D, index: number, factor: number) => void,
): Promise<Map<number, Uint8Array>> {
  const task = openPdfjs(bytes);
  const doc = await task.promise;
  const out = new Map<number, Uint8Array>();
  try {
    for (const index of indices) {
      const page = await doc.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(3, 5000 / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, viewport }).promise;
      paint(ctx, index, scale);
      const blob = await new Promise<Blob>((res, rej) =>
        canvas.toBlob((b) => (b ? res(b) : rej(new Error('Canvas export failed'))), 'image/png'),
      );
      out.set(index, new Uint8Array(await blob.arrayBuffer()));
    }
  } finally {
    await doc.loadingTask.destroy();
  }
  return out;
}

// Renders a page to a canvas for OCR: about `dpi` dots per inch, capped so very
// large pages don't exhaust memory. `k` is canvas pixels per PDF point.
export async function renderPageCanvas(doc: PDFDocumentProxy, index: number, dpi = 300) {
  const page = await doc.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const k = Math.min(dpi / 72, 5000 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale: k });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport }).promise;
  return { canvas, k };
}
