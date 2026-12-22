import type { ReactNode } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  DownloadCloud,
  FolderOpen,
  ImageOff,
  ImageUp,
  Maximize2,
  PanelLeft,
  Redo2,
  RotateCcwSquare,
  Search,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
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
  toolsOpen: boolean;
  onToggleTools: () => void;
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

// Top bar: file actions, undo/redo, search and zoom. The editing tools live in the
// collapsible panel on the left (ToolsPanel); this bar also shows a second row of
// options for whatever is selected or being drawn.
export default function Toolbar(p: ToolbarProps) {
  const a = p.actions;
  const d = !p.hasDoc;
  const sel = p.selected;
  const showProps = sel ? selectedColor(sel) !== null : ['highlight', 'draw', 'rect', 'ellipse', 'line', 'arrow', 'text', 'note'].includes(p.tool);
  const color = sel ? (selectedColor(sel) ?? p.toolColor) : p.toolColor;
  const isText = sel ? sel.type === 'text' || sel.type === 'textedit' : p.tool === 'text' || p.tool === 'note';
  const isHighlight = sel ? sel.type === 'highlight' : p.tool === 'highlight';
  const size = sel ? (sel.type === 'text' || sel.type === 'textedit' ? sel.size : 'width' in sel ? sel.width : p.style.width) : isText ? p.style.fontSize : p.style.width;
  const hasContext = showProps || !!sel || p.pageSelectionSize > 1;

  return (
    <header className="toolbar">
      <div className="row">
        <Btn
          icon={<PanelLeft size={17} />}
          title={p.toolsOpen ? 'Hide the tools panel' : 'Show the tools panel'}
          active={p.toolsOpen}
          onClick={p.onToggleTools}
        />
        <div className="brand">
          <img className="logo" src={`${import.meta.env.BASE_URL}nebula-pdf.png`} alt="" />
          Nebula PDF
        </div>
        <Btn icon={<FolderOpen size={17} />} label="Open" title="Open a PDF (Ctrl+O)" onClick={a.open} />
        <Btn icon={<Download size={17} />} label="Save" title="Download edited PDF (Ctrl+S)" primary disabled={d} onClick={a.save} />
        <Sep />
        <Btn icon={<Undo2 size={17} />} title="Undo (Ctrl+Z)" disabled={!p.canUndo} onClick={a.undo} />
        <Btn icon={<Redo2 size={17} />} title="Redo (Ctrl+Y)" disabled={!p.canRedo} onClick={a.redo} />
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
      {hasContext && (
        <div className="row context">
          {showProps && (
            <>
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
      )}
    </header>
  );
}
