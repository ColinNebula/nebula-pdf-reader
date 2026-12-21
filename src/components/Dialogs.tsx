import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PageNumberOptions, WatermarkOptions } from '../pdf/edit';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export type StampResult =
  | { kind: 'watermark'; options: WatermarkOptions }
  | { kind: 'numbers'; options: PageNumberOptions };

export function StampDialog({ onClose, onApply }: { onClose: () => void; onApply: (r: StampResult) => void }) {
  const [tab, setTab] = useState<'watermark' | 'numbers'>('watermark');
  const [wm, setWm] = useState<WatermarkOptions>({ text: 'CONFIDENTIAL', size: 64, color: '#d62839', opacity: 0.25, angle: 45 });
  const [pn, setPn] = useState<PageNumberOptions>({
    format: 'Page {n} of {total}',
    size: 10,
    color: '#333333',
    position: 'center',
    vertical: 'bottom',
    start: 1,
  });

  return (
    <Modal title="Watermark & page numbers" onClose={onClose}>
      <div className="tabs">
        <button className={tab === 'watermark' ? 'active' : ''} onClick={() => setTab('watermark')}>Watermark</button>
        <button className={tab === 'numbers' ? 'active' : ''} onClick={() => setTab('numbers')}>Page numbers</button>
      </div>
      {tab === 'watermark' ? (
        <div className="form-grid">
          <label>Text<input value={wm.text} onChange={(e) => setWm({ ...wm, text: e.target.value })} /></label>
          <label>Size<input type="number" min={8} max={300} value={wm.size} onChange={(e) => setWm({ ...wm, size: +e.target.value })} /></label>
          <label>Angle<input type="number" min={-180} max={180} value={wm.angle} onChange={(e) => setWm({ ...wm, angle: +e.target.value })} /></label>
          <label>Opacity<input type="range" min={0.05} max={1} step={0.05} value={wm.opacity} onChange={(e) => setWm({ ...wm, opacity: +e.target.value })} /></label>
          <label>Color<input type="color" value={wm.color} onChange={(e) => setWm({ ...wm, color: e.target.value })} /></label>
        </div>
      ) : (
        <div className="form-grid">
          <label>Format<input value={pn.format} onChange={(e) => setPn({ ...pn, format: e.target.value })} /></label>
          <label>Size<input type="number" min={6} max={48} value={pn.size} onChange={(e) => setPn({ ...pn, size: +e.target.value })} /></label>
          <label>Start at<input type="number" value={pn.start} onChange={(e) => setPn({ ...pn, start: +e.target.value })} /></label>
          <label>Horizontal
            <select value={pn.position} onChange={(e) => setPn({ ...pn, position: e.target.value as PageNumberOptions['position'] })}>
              <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
            </select>
          </label>
          <label>Vertical
            <select value={pn.vertical} onChange={(e) => setPn({ ...pn, vertical: e.target.value as PageNumberOptions['vertical'] })}>
              <option value="bottom">Bottom</option><option value="top">Top</option>
            </select>
          </label>
          <label>Color<input type="color" value={pn.color} onChange={(e) => setPn({ ...pn, color: e.target.value })} /></label>
          <p className="hint">Use {'{n}'} for the page number and {'{total}'} for the page count.</p>
        </div>
      )}
      <div className="modal-actions">
        <button onClick={onClose}>Cancel</button>
        <button
          className="primary"
          onClick={() => onApply(tab === 'watermark' ? { kind: 'watermark', options: wm } : { kind: 'numbers', options: pn })}
        >
          Apply to all pages
        </button>
      </div>
    </Modal>
  );
}

export function SignatureDialog({ onClose, onUse }: { onClose: () => void; onUse: (dataUrl: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * canvas.current!.width) / r.width, y: ((e.clientY - r.top) * canvas.current!.height) / r.height };
  };
  const down = (e: React.PointerEvent) => {
    drawing.current = true;
    canvas.current!.setPointerCapture(e.pointerId);
    const ctx = canvas.current!.getContext('2d')!;
    const { x, y } = pos(e);
    ctx.strokeStyle = '#10204a';
    ctx.lineWidth = 3;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.01, y);
    ctx.stroke();
    setEmpty(false);
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const ctx = canvas.current!.getContext('2d')!;
    const { x, y } = pos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const clear = () => {
    const c = canvas.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
  };
  const use = () => {
    // Crop to the inked area so the placed image hugs the signature.
    const c = canvas.current!;
    const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++)
        if (data.data[(y * c.width + x) * 4 + 3] > 0) {
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
    const pad = 4;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
    x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
    const out = document.createElement('canvas');
    out.width = x1 - x0 + 1;
    out.height = y1 - y0 + 1;
    out.getContext('2d')!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    onUse(out.toDataURL('image/png'));
  };

  return (
    <Modal title="Draw your signature" onClose={onClose}>
      <canvas
        ref={canvas}
        width={560}
        height={200}
        className="signature-pad"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => (drawing.current = false)}
      />
      <div className="modal-actions">
        <button onClick={clear}>Clear</button>
        <button onClick={onClose}>Cancel</button>
        <button className="primary" disabled={empty} onClick={use}>Place signature</button>
      </div>
    </Modal>
  );
}
