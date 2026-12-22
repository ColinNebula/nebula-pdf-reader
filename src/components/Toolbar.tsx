import type { ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Circle,
  Copy,
  Download,
  EyeOff,
  FilePlus,
  FilePlus2,
  FolderOpen,
  Highlighter,
  Image as ImageIcon,
  Minus,
  MousePointer2,
  Pencil,
  PenLine,
  Redo2,
  RotateCcw,
  RotateCw,
  ScanLine,
  Scissors,
  Search,
  ShieldCheck,
  Square,
  StickyNote,
  Stamp,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
  ChevronUp,
  ChevronDown,
  Maximize2,
  TextCursorInput,
  ImageUp,
  RotateCcwSquare,
  ImageOff,
  Lock,
  ScanText,
  DownloadCloud,
} from 'lucide-react';
import type { Annotation, DrawStyle, Tool } from '../types';

export function Btn({
  icon,
  label,
  title,
  active,
  disabled,
  onClick,
  primary,
}: {
  icon: ReactNode;
  label?: string;
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      className={`btn${active ? ' active' : ''}${primary ? ' primary' : ''}`}
      title={title}
      disabled={disabled}
      // Keep the text selection alive so "Highlight selection" can read it.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon}
      {label && <span>{label}</span>}
    </button>
  );
}

const TOOLS: { tool: Tool; icon: ReactNode; title: string }[] = [
  { tool: 'cursor', icon: <MousePointer2 size={17} />, title: 'Select / move (Esc)' },
  { tool: 'highlight', icon: <Highlighter size={17} />, title: 'Highlight area' },
  { tool: 'draw', icon: <Pencil size={17} />, title: 'Freehand draw' },
  { tool: 'rect', icon: <Square size={17} />, title: 'Rectangle' },
  { tool: 'ellipse', icon: <Circle size={17} />, title: 'Ellipse' },
  { tool: 'line', icon: <Minus size={17} />, title: 'Line' },
  { tool: 'arrow', icon: <ArrowUpRight size={17} />, title: 'Arrow' },
  { tool: 'text', icon: <Type size={17} />, title: 'Text box' },
  { tool: 'note', icon: <StickyNote size={17} />, title: 'Sticky note' },
];

export interface ToolbarProps {
  hasDoc: boolean;
  tool: Tool;
  setTool: (t: Tool) => void;
  canUndo: boolean;
  canRedo: boolean;
  scale: number;
  query: string;
  setQuery: (q: string) => void;
  hitCount: number;
  hitIndex: number;
  stepHit: (d: number) => void;
  selected: Annotation | null;
  toolColor: string;
  style: DrawStyle;
  redactCount: number;
  pageSelectionSize: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  searchRef: React.RefObject<HTMLInputElement | null>;
  canInstall: boolean;
  protectedDoc: boolean;
  onInstall: () => void;
  actions: {
    open: () => void;
    save: () => void;
    merge: () => void;
    undo: () => void;
    redo: () => void;
    zoom: (d: number) => void;
    fit: () => void;
    rotate: (d: number) => void;
    remove: () => void;
    duplicate: () => void;
    blank: () => void;
    move: (d: number) => void;
    extract: () => void;
    highlightSelection: () => void;
    addImage: () => void;
    signature: () => void;
    applyRedactions: () => void;
    stamp: () => void;
    setColor: (c: string) => void;
    setWidth: (w: number) => void;
    deleteSelected: () => void;
    replaceImage: () => void;
    removeImage: () => void;
    security: () => void;
    ocr: () => void;
    resetImage: () => void;
  };
}

const Sep = () => <span className="sep" />;

function selectedColor(a: Annotation) {
  return a.type === 'image' || a.type === 'redact' || a.type === 'imageedit' ? null : a.color;
}

export default function Toolbar(p: ToolbarProps) {
  const a = p.actions;
  const d = !p.hasDoc;
  const sel = p.selected;
  const showProps = sel ? selectedColor(sel) !== null : ['highlight', 'draw', 'rect', 'ellipse', 'line', 'arrow', 'text', 'note'].includes(p.tool);
  const color = sel ? (selectedColor(sel) ?? p.toolColor) : p.toolColor;
  const isText = sel ? sel.type === 'text' || sel.type === 'textedit' : p.tool === 'text' || p.tool === 'note';
  const isHighlight = sel ? sel.type === 'highlight' : p.tool === 'highlight';
  const size = sel ? (sel.type === 'text' || sel.type === 'textedit' ? sel.size : 'width' in sel ? sel.width : p.style.width) : isText ? p.style.fontSize : p.style.width;

  return (
    <header className="toolbar">
      <div className="row">
        <div className="brand">
          <img className="logo" src={`${import.meta.env.BASE_URL}nebula-pdf.png`} alt="" />
          Nebula PDF
        </div>
        <Btn icon={<FolderOpen size={17} />} label="Open" title="Open a PDF (Ctrl+O)" onClick={a.open} />
        <Btn icon={<Download size={17} />} label="Save" title="Download edited PDF (Ctrl+S)" primary disabled={d} onClick={a.save} />
        <Sep />
        <Btn icon={<Undo2 size={17} />} title="Undo (Ctrl+Z)" disabled={!p.canUndo} onClick={a.undo} />
        <Btn icon={<Redo2 size={17} />} title="Redo (Ctrl+Y)" disabled={!p.canRedo} onClick={a.redo} />
        <Sep />
        <Btn icon={<RotateCcw size={17} />} title="Rotate page left" disabled={d} onClick={() => a.rotate(-90)} />
        <Btn icon={<RotateCw size={17} />} title="Rotate page right" disabled={d} onClick={() => a.rotate(90)} />
        <Btn icon={<Trash2 size={17} />} title="Delete page(s)" disabled={d} onClick={a.remove} />
        <Btn icon={<Copy size={17} />} title="Duplicate page(s)" disabled={d} onClick={a.duplicate} />
        <Btn icon={<FilePlus size={17} />} title="Insert blank page after" disabled={d} onClick={a.blank} />
        <Btn icon={<ArrowUp size={17} />} title="Move page(s) up" disabled={d || !p.canMoveUp} onClick={() => a.move(-1)} />
        <Btn icon={<ArrowDown size={17} />} title="Move page(s) down" disabled={d || !p.canMoveDown} onClick={() => a.move(1)} />
        <Btn icon={<Scissors size={17} />} label="Extract" title="Save selected pages as a new PDF" disabled={d} onClick={a.extract} />
        <Btn icon={<FilePlus2 size={17} />} label="Merge" title="Append another PDF" disabled={d} onClick={a.merge} />
        <Sep />
        <Btn icon={<ScanText size={17} />} label="OCR" title="Recognize text in scanned pages" disabled={d} onClick={a.ocr} />
        <Btn icon={<Lock size={17} />} label="Password" title="Set or remove a password for saved copies" disabled={d} active={p.protectedDoc} onClick={a.security} />
        <Btn icon={<Stamp size={17} />} label="Stamp" title="Watermark / page numbers" disabled={d} onClick={a.stamp} />
        <div className="grow" />
        <div className="search">
          <Search size={15} />
          <input
            ref={p.searchRef}
            placeholder="Search text"
            value={p.query}
            disabled={d}
            onChange={(e) => p.setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && p.stepHit(e.shiftKey ? -1 : 1)}
          />
          {p.query && (
            <>
              <small>{p.hitCount ? `${p.hitIndex + 1}/${p.hitCount} pages` : 'No match'}</small>
              <Btn icon={<ChevronUp size={15} />} title="Previous match" disabled={!p.hitCount} onClick={() => p.stepHit(-1)} />
              <Btn icon={<ChevronDown size={15} />} title="Next match" disabled={!p.hitCount} onClick={() => p.stepHit(1)} />
            </>
          )}
        </div>
        <Btn icon={<ZoomOut size={17} />} title="Zoom out (Ctrl+-)" disabled={d} onClick={() => a.zoom(-1)} />
        <span className="zoom">{Math.round(p.scale * 100)}%</span>
        <Btn icon={<ZoomIn size={17} />} title="Zoom in (Ctrl++)" disabled={d} onClick={() => a.zoom(1)} />
        <Btn icon={<Maximize2 size={16} />} title="Fit to width" disabled={d} onClick={a.fit} />
        {p.canInstall && <Btn icon={<DownloadCloud size={17} />} label="Install" title="Install Nebula PDF as an app" onClick={p.onInstall} />}
      </div>
      <div className="row">
        {TOOLS.map((t) => (
          <Btn key={t.tool} icon={t.icon} title={t.title} disabled={d} active={p.tool === t.tool} onClick={() => p.setTool(t.tool)} />
        ))}
        <Btn icon={<TextCursorInput size={17} />} label="Edit text" title="Click existing text to edit or rewrite it" disabled={d} active={p.tool === 'edittext'} onClick={() => p.setTool('edittext')} />
        <Btn icon={<ScanLine size={17} />} label="Highlight text" title="Highlight the selected text" disabled={d} onClick={a.highlightSelection} />
        <Sep />
        <Btn icon={<ImageUp size={17} />} label="Edit image" title="Click an existing image to move, resize, replace or remove it" disabled={d} active={p.tool === 'editimage'} onClick={() => p.setTool('editimage')} />
        <Btn icon={<ImageIcon size={17} />} label="Image" title="Insert an image" disabled={d} onClick={a.addImage} />
        <Btn icon={<PenLine size={17} />} label="Sign" title="Draw and place a signature" disabled={d} onClick={a.signature} />
        <Sep />
        <Btn icon={<EyeOff size={17} />} label="Redact" title="Mark an area for redaction" disabled={d} active={p.tool === 'redact'} onClick={() => p.setTool('redact')} />
        <Btn
          icon={<ShieldCheck size={17} />}
          label={p.redactCount ? `Apply ${p.redactCount}` : 'Apply'}
          title="Permanently remove the content under redaction boxes"
          disabled={d || !p.redactCount}
          onClick={a.applyRedactions}
        />
        {showProps && (
          <>
            <Sep />
            <label className="prop" title={isHighlight ? 'Highlight color' : 'Color'}>
              <input type="color" value={color} onChange={(e) => a.setColor(e.target.value)} />
            </label>
            {!isHighlight && (
              <label className="prop">
                <span>{isText ? 'Size' : 'Width'}</span>
                <input
                  type="number"
                  min={1}
                  max={isText ? 96 : 24}
                  value={size}
                  onChange={(e) => a.setWidth(Math.max(1, +e.target.value || 1))}
                />
              </label>
            )}
          </>
        )}
        {sel?.type === 'imageedit' && (
          <>
            <Sep />
            <Btn icon={<ImageUp size={17} />} label="Replace…" title="Replace this image with another file" onClick={a.replaceImage} />
            <Btn icon={<ImageOff size={17} />} label="Remove" title="Remove this image from the page (Del)" active={sel.mode === 'delete'} onClick={a.removeImage} />
            <Btn icon={<RotateCcwSquare size={17} />} label="Reset" title="Undo all changes to this image" onClick={a.resetImage} />
          </>
        )}
        {sel && sel.type !== 'imageedit' && (
          <Btn icon={<Trash2 size={17} />} label="Delete" title="Delete selected annotation (Del)" onClick={a.deleteSelected} />
        )}
        <div className="grow" />
        {p.pageSelectionSize > 1 && <small className="muted">{p.pageSelectionSize} pages selected</small>}
      </div>
    </header>
  );
}
