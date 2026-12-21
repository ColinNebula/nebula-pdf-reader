import { useEffect, useRef, useState } from 'react';
import { TextLayer } from 'pdfjs-dist';
import type { PDFDocumentProxy } from '../pdf/pdfjs';
import { useVisible } from '../useVisible';
import AnnotationLayer from './AnnotationLayer';
import type { Annotation, DrawStyle, Tool } from '../types';
import { findImages, type ImageBox } from '../pdf/imageEdit';

interface Props {
  pdf: PDFDocumentProxy;
  index: number;
  width: number;
  height: number;
  scale: number;
  annotations: Annotation[];
  tool: Tool;
  style: DrawStyle;
  selectedId: string | null;
  editingId: string | null;
  query: string;
  onSelect: (id: string | null) => void;
  onCreate: (a: Annotation) => void;
  onChange: (a: Annotation) => void;
  onChangeEnd: () => void;
  onEdit: (id: string | null) => void;
  onDelete: (id: string) => void;
  onToolDone: () => void;
  onTextClick: (x: number, y: number) => void; // view-space point, in edit-text mode
  onImagePick: (box: ImageBox) => void;
}

const isCancel = (e: unknown) => (e as { name?: string })?.name === 'RenderingCancelledException';

export default function PageView(p: Props) {
  const { pdf, index, width, height, scale } = p;
  const ref = useRef<HTMLDivElement>(null);
  const canvasHost = useRef<HTMLDivElement>(null);
  const textHost = useRef<HTMLDivElement>(null);
  const textDivs = useRef<HTMLElement[]>([]);
  const queryRef = useRef(p.query);
  const visible = useVisible(ref);
  const [imageBoxes, setImageBoxes] = useState<ImageBox[]>([]);
  const imageMode = p.tool === 'editimage';

  // Existing images are located only while the Edit image tool is active.
  useEffect(() => {
    if (!imageMode || !visible) {
      setImageBoxes([]);
      return;
    }
    let cancelled = false;
    pdf
      .getPage(index + 1)
      .then(findImages)
      .then((boxes) => !cancelled && setImageBoxes(boxes))
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [imageMode, visible, pdf, index]);

  const applyQuery = () => {
    const q = queryRef.current.trim().toLowerCase();
    for (const d of textDivs.current) d.classList.toggle('hit', !!q && (d.textContent ?? '').toLowerCase().includes(q));
  };

  useEffect(() => {
    queryRef.current = p.query;
    applyQuery();
  }, [p.query]);

  useEffect(() => {
    const canvasEl = canvasHost.current!;
    const textEl = textHost.current!;
    if (!visible) {
      canvasEl.replaceChildren();
      textEl.replaceChildren();
      textDivs.current = [];
      return;
    }
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    let textLayer: TextLayer | null = null;

    (async () => {
      const page = await pdf.getPage(index + 1);
      if (cancelled) return;
      const dpr = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale });
      // Render into a fresh canvas and swap it in, so zooming never flickers blank.
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      const render = page.render({
        canvas,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      });
      task = render;
      await render.promise;
      if (cancelled) return;
      canvasEl.replaceChildren(canvas);

      const container = document.createElement('div');
      container.className = 'textLayer';
      textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container, viewport });
      await textLayer.render();
      if (cancelled) return;
      textEl.replaceChildren(container);
      textDivs.current = textLayer.textDivs;
      applyQuery();
    })().catch((e) => {
      if (!isCancel(e)) console.error(e);
    });

    return () => {
      cancelled = true;
      task?.cancel();
      textLayer?.cancel();
    };
  }, [visible, pdf, index, scale]);

  return (
    <div
      ref={ref}
      className={`page${p.tool === 'edittext' ? ' edit-text' : ''}`}
      data-page={index}
      style={{ width: width * scale, height: height * scale, ['--scale-factor' as string]: scale, ['--user-unit' as string]: 1 }}
      onPointerDown={() => p.onSelect(null)}
      onClick={(e) => {
        if (p.tool !== 'edittext' || (e.target as Element).closest('.annotation-layer')) return;
        const r = e.currentTarget.getBoundingClientRect();
        p.onTextClick((e.clientX - r.left) / scale, (e.clientY - r.top) / scale);
      }}
    >
      <div ref={canvasHost} className="page-canvas" />
      <div ref={textHost} className="page-text" />
      <AnnotationLayer
        width={width}
        height={height}
        scale={scale}
        annotations={p.annotations}
        tool={p.tool}
        style={p.style}
        selectedId={p.selectedId}
        editingId={p.editingId}
        onSelect={p.onSelect}
        onCreate={p.onCreate}
        onChange={p.onChange}
        onChangeEnd={p.onChangeEnd}
        onEdit={p.onEdit}
        onDelete={p.onDelete}
        onToolDone={p.onToolDone}
        imageBoxes={imageBoxes}
        onImagePick={p.onImagePick}
      />
    </div>
  );
}
