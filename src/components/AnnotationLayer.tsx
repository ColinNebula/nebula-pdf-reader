import { useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { LINE_HEIGHT, TEXT_PAD } from '../pdf/edit';
import { bounds, newId, normRect, withBounds } from '../pdf/geometry';
import { NOTE_BG, type Annotation, type DrawStyle, type Rect, type Tool } from '../types';
import type { ImageBox } from '../pdf/imageEdit';

interface Props {
  width: number; // page size at scale 1
  height: number;
  scale: number;
  annotations: Annotation[];
  tool: Tool;
  style: DrawStyle;
  selectedId: string | null;
  editingId: string | null;
  onSelect: (id: string | null) => void;
  onCreate: (a: Annotation) => void;
  onChange: (a: Annotation) => void; // live update while dragging/typing
  onChangeEnd: () => void;
  onEdit: (id: string | null) => void;
  onDelete: (id: string) => void;
  onToolDone: () => void;
  imageBoxes: ImageBox[]; // existing images, shown as clickable targets in edit-image mode
  onImagePick: (box: ImageBox) => void;
}

const TEXT_STYLE = {
  fontFamily: 'Helvetica, Arial, sans-serif',
  lineHeight: LINE_HEIGHT,
  padding: TEXT_PAD,
  margin: 0,
  boxSizing: 'border-box' as const,
  whiteSpace: 'pre-wrap' as const,
  overflowWrap: 'break-word' as const,
};

function arrowHead(a: { x1: number; y1: number; x2: number; y2: number; width: number }) {
  const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
  const len = 8 + a.width * 2;
  return [-1, 1].map((side) => {
    const t = ang + Math.PI + (side * Math.PI) / 7;
    return { x: a.x2 + Math.cos(t) * len, y: a.y2 + Math.sin(t) * len };
  });
}

function Shape({ a }: { a: Annotation }) {
  const hit = (children: React.ReactNode) => <g>{children}</g>;
  switch (a.type) {
    case 'highlight':
      return <rect x={a.x} y={a.y} width={a.w} height={a.h} fill={a.color} style={{ mixBlendMode: 'multiply' }} />;
    case 'redact':
      return (
        <rect
          x={a.x}
          y={a.y}
          width={a.w}
          height={a.h}
          fill="rgba(0,0,0,0.55)"
          stroke="#ff3b5c"
          strokeWidth={1.5}
          strokeDasharray="5 3"
        />
      );
    case 'rect':
    case 'ellipse': {
      const common = { stroke: a.color, strokeWidth: a.width, fill: a.fill ?? 'none' };
      const hitProps = { fill: 'none', stroke: 'transparent', strokeWidth: Math.max(a.width, 12), pointerEvents: 'stroke' as const };
      return a.type === 'rect' ? (
        hit(
          <>
            <rect x={a.x} y={a.y} width={a.w} height={a.h} {...common} />
            <rect x={a.x} y={a.y} width={a.w} height={a.h} {...hitProps} />
          </>,
        )
      ) : (
        hit(
          <>
            <ellipse cx={a.x + a.w / 2} cy={a.y + a.h / 2} rx={a.w / 2} ry={a.h / 2} {...common} />
            <ellipse cx={a.x + a.w / 2} cy={a.y + a.h / 2} rx={a.w / 2} ry={a.h / 2} {...hitProps} />
          </>,
        )
      );
    }
    case 'line':
    case 'arrow': {
      const heads = a.type === 'arrow' ? arrowHead(a) : [];
      return (
        <g>
          <g stroke={a.color} strokeWidth={a.width} strokeLinecap="round">
            <line x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} />
            {heads.map((p, i) => (
              <line key={i} x1={a.x2} y1={a.y2} x2={p.x} y2={p.y} />
            ))}
          </g>
          <line
            x1={a.x1}
            y1={a.y1}
            x2={a.x2}
            y2={a.y2}
            stroke="transparent"
            strokeWidth={Math.max(a.width, 12)}
            pointerEvents="stroke"
          />
        </g>
      );
    }
    case 'draw': {
      const d = a.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
      return (
        <g>
          <path d={d} fill="none" stroke={a.color} strokeWidth={a.width} strokeLinecap="round" strokeLinejoin="round" />
          <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(a.width, 12)} pointerEvents="stroke" />
        </g>
      );
    }
    case 'image':
      return <image href={a.dataUrl} x={a.x} y={a.y} width={a.w} height={a.h} preserveAspectRatio="none" />;
    case 'text':
    case 'textedit':
    case 'imageedit':
      return null; // rendered by TextBox / TextEditBox / ImageEditBox
  }
}

export default function AnnotationLayer(p: Props) {
  const { width, height, scale, annotations, tool, style, selectedId, editingId, imageBoxes } = p;
  const svgRef = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const cursor = tool === 'cursor';
  // In both of these modes the page underneath (text layer) stays clickable.
  const imageMode = tool === 'editimage';
  const passive = cursor || tool === 'edittext';

  const toPt = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };

  const track = (onMove: (ev: PointerEvent) => void, onUp: () => void) => {
    const move = (ev: PointerEvent) => onMove(ev);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onUp();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  function startCreate(e: RPointerEvent) {
    if (passive || imageMode || e.button !== 0) return;
    e.preventDefault();
    p.onSelect(null);
    const start = toPt(e);
    const id = newId();
    const points: [number, number][] = [[start.x, start.y]];
    let last = start;

    const build = (cur: { x: number; y: number }): Annotation => {
      const r = normRect(start.x, start.y, cur.x, cur.y);
      switch (tool) {
        case 'highlight':
          return { id, type: 'highlight', ...r, color: style.color };
        case 'rect':
        case 'ellipse':
          return { id, type: tool, ...r, color: style.color, width: style.width, fill: null };
        case 'line':
        case 'arrow':
          return { id, type: tool, x1: start.x, y1: start.y, x2: cur.x, y2: cur.y, color: style.color, width: style.width };
        case 'draw':
          return { id, type: 'draw', points: [...points], color: style.color, width: style.width };
        case 'text':
        case 'note':
          return { id, type: 'text', ...r, text: '', size: style.fontSize, color: style.color, bg: tool === 'note' ? NOTE_BG : null };
        default:
          return { id, type: 'redact', ...r };
      }
    };

    setDraft(build(start));
    track(
      (ev) => {
        last = toPt(ev);
        if (tool === 'draw') points.push([last.x, last.y]);
        setDraft(build(last));
      },
      () => {
        setDraft(null);
        let a = build(last);
        const b = bounds(a);
        const tiny = b.w < 4 && b.h < 4;
        if (a.type === 'text') {
          if (tiny) a = { ...a, x: start.x, y: start.y, w: tool === 'note' ? 160 : 180, h: tool === 'note' ? 100 : 40 };
          p.onCreate(a);
          p.onEdit(a.id);
          p.onToolDone();
        } else if (tool === 'draw' ? points.length > 1 : !tiny) {
          p.onCreate(a);
        }
      },
    );
  }

  function startDrag(e: RPointerEvent, a: Annotation, kind: 'move' | 'resize') {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    p.onSelect(a.id);
    const start = toPt(e);
    const b = bounds(a);
    let moved = false;
    track(
      (ev) => {
        const cur = toPt(ev);
        const dx = cur.x - start.x;
        const dy = cur.y - start.y;
        let r: Rect;
        if (kind === 'move') {
          r = { ...b, x: b.x + dx, y: b.y + dy };
        } else if (a.type === 'image' || (a.type === 'imageedit' && a.mode === 'keep')) {
          const w = Math.max(b.w + dx, 8);
          r = { ...b, w, h: (w * b.h) / b.w };
        } else {
          r = { ...b, w: Math.max(b.w + dx, 6), h: Math.max(b.h + dy, 6) };
        }
        moved = true;
        p.onChange(withBounds(a, r));
      },
      () => moved && p.onChangeEnd(),
    );
  }

  const all = draft ? [...annotations, draft] : annotations;
  const selected = annotations.find((a) => a.id === selectedId);
  const sb = selected && bounds(selected);

  return (
    <svg
      ref={svgRef}
      className="annotation-layer"
      width={width * scale}
      height={height * scale}
      viewBox={`0 0 ${width} ${height}`}
      style={{ pointerEvents: passive ? 'none' : 'auto', cursor: passive ? 'default' : imageMode ? 'pointer' : 'crosshair', touchAction: passive ? 'auto' : 'none' }}
      onPointerDown={startCreate}
    >
      {all.map((a) => {
        const isDraft = a.id === draft?.id;
        const interactive = (cursor || (tool === 'edittext' && a.type === 'textedit')) && !isDraft;
        return (
          <g
            key={a.id}
            style={{ pointerEvents: interactive ? 'visiblePainted' : 'none', cursor: interactive ? 'move' : undefined }}
            onPointerDown={
              interactive && editingId !== a.id
                ? tool === 'edittext'
                  ? (e) => {
                      e.stopPropagation();
                      p.onSelect(a.id);
                      p.onEdit(a.id);
                    }
                  : (e) => startDrag(e, a, 'move')
                : undefined
            }
            // Keep the freshly opened text input focused (mousedown would otherwise blur it).
            onMouseDown={interactive && tool === 'edittext' ? (e) => e.preventDefault() : undefined}
            onDoubleClick={interactive && (a.type === 'text' || a.type === 'textedit') ? () => p.onEdit(a.id) : undefined}
          >
            {a.type === 'imageedit' ? (
              <ImageEditBox a={a} />
            ) : a.type === 'textedit' ? (
              <TextEditBox
                a={a}
                editing={editingId === a.id}
                onChange={p.onChange}
                onDone={(unchanged) => {
                  p.onChangeEnd();
                  p.onEdit(null);
                  if (unchanged) p.onDelete(a.id);
                }}
              />
            ) : a.type === 'text' ? (
              <TextBox a={a} editing={editingId === a.id} onChange={p.onChange} onDone={(empty) => {
                p.onChangeEnd();
                p.onEdit(null);
                if (empty) p.onDelete(a.id);
              }} />
            ) : (
              <Shape a={a} />
            )}
          </g>
        );
      })}
      {imageMode &&
        imageBoxes.map((b) => (
          <rect
            key={b.index}
            x={b.x}
            y={b.y}
            width={b.w}
            height={b.h}
            fill="rgba(139,123,255,0.14)"
            stroke="#8b7bff"
            strokeWidth={1.5}
            strokeDasharray="5 3"
            style={{ cursor: 'pointer' }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              p.onImagePick(b);
            }}
          />
        ))}
      {sb && selected && cursor && (
        <g>
          <rect
            x={sb.x - 2}
            y={sb.y - 2}
            width={sb.w + 4}
            height={sb.h + 4}
            fill="none"
            stroke="#8b7bff"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            pointerEvents="none"
          />
          {selected.type !== 'textedit' && !(selected.type === 'imageedit' && selected.mode === 'delete') && (
          <rect
            x={sb.x + sb.w - 3}
            y={sb.y + sb.h - 3}
            width={9}
            height={9}
            rx={2}
            fill="#8b7bff"
            style={{ pointerEvents: 'all', cursor: 'nwse-resize' }}
            onPointerDown={(e) => startDrag(e, selected, 'resize')}
          />
          )}
        </g>
      )}
    </svg>
  );
}

function TextBox({
  a,
  editing,
  onChange,
  onDone,
}: {
  a: Extract<Annotation, { type: 'text' }>;
  editing: boolean;
  onChange: (a: Annotation) => void;
  onDone: (empty: boolean) => void;
}) {
  const css = { ...TEXT_STYLE, fontSize: a.size, color: a.color, background: a.bg ?? 'transparent', width: '100%', height: '100%' };
  return (
    <>
      <rect x={a.x} y={a.y} width={a.w} height={a.h} fill="transparent" />
      <foreignObject x={a.x} y={a.y} width={a.w} height={a.h} overflow="visible">
        {editing ? (
          <textarea
            autoFocus
            value={a.text}
            style={{ ...css, border: 'none', outline: 'none', resize: 'none', display: 'block', overflow: 'visible' }}
            onChange={(e) => onChange({ ...a, text: e.target.value })}
            onBlur={(e) => onDone(!e.target.value.trim())}
            onKeyDown={(e) => e.key === 'Escape' && (e.target as HTMLElement).blur()}
            onPointerDown={(e) => e.stopPropagation()}
          />
        ) : (
          <div style={css}>{a.text}</div>
        )}
      </foreignObject>
    </>
  );
}

const FAMILY = {
  sans: 'Helvetica, Arial, sans-serif',
  serif: '"Times New Roman", Times, serif',
  mono: '"Courier New", Courier, monospace',
};

// Replacement for a run of existing text: a background-coloured cover over the
// original, with the new text drawn on the original baseline.
function TextEditBox({
  a,
  editing,
  onChange,
  onDone,
}: {
  a: Extract<Annotation, { type: 'textedit' }>;
  editing: boolean;
  onChange: (a: Annotation) => void;
  onDone: (unchanged: boolean) => void;
}) {
  const font = {
    fontFamily: FAMILY[a.family],
    fontWeight: a.bold ? 700 : 400,
    fontStyle: a.italic ? ('italic' as const) : ('normal' as const),
  };
  return (
    <>
      <rect x={a.x - 1} y={a.y - 1} width={a.w + 2} height={a.h + 2} fill={a.bg} />
      {editing ? (
        <foreignObject x={a.ox - 4} y={a.oy - a.size * 1.05} width={Math.max(a.w, 160) + 80} height={a.size * 1.5 + 4} overflow="visible">
          <input
            autoFocus
            value={a.text}
            spellCheck={false}
            style={{
              ...font,
              width: '100%',
              height: '100%',
              boxSizing: 'border-box',
              fontSize: a.size,
              color: a.color,
              background: a.bg,
              border: '1.5px solid #8b7bff',
              borderRadius: 2,
              outline: 'none',
              padding: '0 3px',
            }}
            onFocus={(e) => e.target.select()}
            onChange={(e) => onChange({ ...a, text: e.target.value })}
            onBlur={(e) => onDone(e.target.value === a.original)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLElement).blur();
              else if (e.key === 'Escape') {
                onChange({ ...a, text: a.original });
                setTimeout(() => (e.target as HTMLElement).blur());
              }
              e.stopPropagation();
            }}
            onPointerDown={(e) => e.stopPropagation()}
          />
        </foreignObject>
      ) : (
        <text x={a.ox} y={a.oy} fontSize={a.size} fill={a.color} style={{ ...font, whiteSpace: 'pre' }}>
          {a.text}
        </text>
      )}
    </>
  );
}

// An existing image after editing: the original spot is covered, and the
// (moved) original pixels or the replacement are drawn where it should end up.
function ImageEditBox({ a }: { a: Extract<Annotation, { type: 'imageedit' }> }) {
  return (
    <>
      <rect x={a.ox - 0.5} y={a.oy - 0.5} width={a.ow + 1} height={a.oh + 1} fill={a.bg} />
      {a.mode === 'delete' ? (
        <rect
          x={a.ox}
          y={a.oy}
          width={a.ow}
          height={a.oh}
          fill="rgba(255,92,122,0.08)"
          stroke="#ff5c7a"
          strokeWidth={1.5}
          strokeDasharray="5 3"
        />
      ) : a.mode === 'replace' && a.dataUrl ? (
        <image href={a.dataUrl} x={a.x} y={a.y} width={a.w} height={a.h} preserveAspectRatio="xMidYMid meet" />
      ) : (
        <image href={a.crop} x={a.x} y={a.y} width={a.w} height={a.h} preserveAspectRatio="none" />
      )}
    </>
  );
}
