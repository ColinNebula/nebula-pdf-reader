import { useEffect, useRef } from 'react';
import type { PDFDocumentProxy } from '../pdf/pdfjs';
import { useVisible } from '../useVisible';

export const THUMB_W = 132;

interface Props {
  pdf: PDFDocumentProxy;
  index: number;
  width: number;
  height: number;
  selected: boolean;
  current: boolean;
  dropBefore: boolean;
  onClick: (e: React.MouseEvent) => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
}

export default function Thumbnail(p: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const visible = useVisible(ref, 400);
  const h = (THUMB_W * p.height) / p.width;

  useEffect(() => {
    const el = host.current!;
    if (!visible) {
      el.replaceChildren();
      return;
    }
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    (async () => {
      const page = await p.pdf.getPage(p.index + 1);
      const dpr = window.devicePixelRatio || 1;
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (THUMB_W / base.width) * dpr });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${THUMB_W}px`;
      canvas.style.height = `${h}px`;
      const render = page.render({ canvas, viewport });
      task = render;
      await render.promise;
      if (!cancelled) el.replaceChildren(canvas);
    })().catch((e) => {
      if (e?.name !== 'RenderingCancelledException') console.error(e);
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [visible, p.pdf, p.index, h]);

  return (
    <div
      ref={ref}
      className={`thumb${p.selected ? ' selected' : ''}${p.current ? ' current' : ''}${p.dropBefore ? ' drop-before' : ''}`}
      draggable
      onClick={p.onClick}
      onDragStart={p.onDragStart}
      onDragOver={p.onDragOver}
      onDrop={p.onDrop}
    >
      <div ref={host} className="thumb-canvas" style={{ width: THUMB_W, height: h }} />
      <span className="thumb-label">{p.index + 1}</span>
    </div>
  );
}
