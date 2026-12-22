import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronRight,
  Circle,
  Copy,
  EyeOff,
  FilePlus,
  FilePlus2,
  Files,
  Highlighter,
  Image as ImageIcon,
  ImageUp,
  Minus,
  MousePointer2,
  Pencil,
  PenLine,
  RotateCcw,
  RotateCw,
  ScanLine,
  ScanText,
  Scissors,
  ShieldCheck,
  Square,
  Stamp,
  StickyNote,
  Lock,
  Trash2,
  Type,
  TextCursorInput,
  PencilRuler,
  ShieldAlert,
} from 'lucide-react';
import type { ToolbarProps } from './Toolbar';

interface Item {
  icon: ReactNode;
  label: string;
  title: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}

interface Section {
  id: string;
  title: string;
  icon: ReactNode;
  items: Item[];
}

const STORAGE_KEY = 'nebula.toolSections';
// Tall windows have room for every group; shorter ones start with the two most used.
const defaultOpen = () => (window.innerHeight >= 800 ? ['pages', 'annotate', 'content', 'protect'] : ['pages', 'annotate']);

function loadOpen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v;
  } catch {
    /* ignore corrupt storage */
  }
  return defaultOpen();
}

// Collapsible groups of tools down the left side. Several groups can be open
// at once; which ones are open is remembered between visits.
export default function ToolsPanel(p: ToolbarProps) {
  const a = p.actions;
  const d = !p.hasDoc;
  const [open, setOpen] = useState<string[]>(loadOpen);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(open));
    } catch {
      /* storage unavailable */
    }
  }, [open]);

  const tool = (t: ToolbarProps['tool'], icon: ReactNode, label: string, title: string): Item => ({
    icon,
    label,
    title,
    active: p.tool === t,
    disabled: d,
    onClick: () => p.setTool(t),
  });

  const sections: Section[] = [
    {
      id: 'pages',
      title: 'Organize pages',
      icon: <Files size={16} />,
      items: [
        { icon: <RotateCcw size={16} />, label: 'Rotate left', title: 'Rotate page left', disabled: d, onClick: () => a.rotate(-90) },
        { icon: <RotateCw size={16} />, label: 'Rotate right', title: 'Rotate page right', disabled: d, onClick: () => a.rotate(90) },
        { icon: <Trash2 size={16} />, label: 'Delete', title: 'Delete page(s)', disabled: d, onClick: a.remove },
        { icon: <Copy size={16} />, label: 'Duplicate', title: 'Duplicate page(s)', disabled: d, onClick: a.duplicate },
        { icon: <FilePlus size={16} />, label: 'Blank page', title: 'Insert blank page after', disabled: d, onClick: a.blank },
        { icon: <ArrowUp size={16} />, label: 'Move up', title: 'Move page(s) up', disabled: d || !p.canMoveUp, onClick: () => a.move(-1) },
        { icon: <ArrowDown size={16} />, label: 'Move down', title: 'Move page(s) down', disabled: d || !p.canMoveDown, onClick: () => a.move(1) },
        { icon: <Scissors size={16} />, label: 'Extract', title: 'Save selected pages as a new PDF', disabled: d, onClick: a.extract },
        { icon: <FilePlus2 size={16} />, label: 'Merge', title: 'Append another PDF', disabled: d, onClick: a.merge },
      ],
    },
    {
      id: 'annotate',
      title: 'Annotate',
      icon: <Highlighter size={16} />,
      items: [
        tool('cursor', <MousePointer2 size={16} />, 'Select', 'Select / move (Esc)'),
        tool('highlight', <Highlighter size={16} />, 'Highlighter', 'Highlight an area'),
        { icon: <ScanLine size={16} />, label: 'Highlight text', title: 'Highlight the selected text', disabled: d, onClick: a.highlightSelection },
        tool('draw', <Pencil size={16} />, 'Draw', 'Freehand draw'),
        tool('rect', <Square size={16} />, 'Rectangle', 'Rectangle'),
        tool('ellipse', <Circle size={16} />, 'Ellipse', 'Ellipse'),
        tool('line', <Minus size={16} />, 'Line', 'Line'),
        tool('arrow', <ArrowUpRight size={16} />, 'Arrow', 'Arrow'),
        tool('text', <Type size={16} />, 'Text box', 'Text box'),
        tool('note', <StickyNote size={16} />, 'Sticky note', 'Sticky note'),
      ],
    },
    {
      id: 'content',
      title: 'Edit content',
      icon: <PencilRuler size={16} />,
      items: [
        tool('edittext', <TextCursorInput size={16} />, 'Edit text', 'Click existing text to edit or rewrite it'),
        tool('editimage', <ImageUp size={16} />, 'Edit image', 'Click an existing image to move, resize, replace or remove it'),
        { icon: <ImageIcon size={16} />, label: 'Insert image', title: 'Insert an image', disabled: d, onClick: a.addImage },
        { icon: <PenLine size={16} />, label: 'Sign', title: 'Draw and place a signature', disabled: d, onClick: a.signature },
      ],
    },
    {
      id: 'protect',
      title: 'Review & protect',
      icon: <ShieldAlert size={16} />,
      items: [
        tool('redact', <EyeOff size={16} />, 'Redact', 'Mark an area for redaction'),
        {
          icon: <ShieldCheck size={16} />,
          label: p.redactCount ? `Apply ${p.redactCount}` : 'Apply',
          title: 'Permanently remove the content under redaction boxes',
          disabled: d || !p.redactCount,
          onClick: a.applyRedactions,
        },
        { icon: <ScanText size={16} />, label: 'OCR', title: 'Recognize text in scanned pages', disabled: d, onClick: a.ocr },
        { icon: <Stamp size={16} />, label: 'Stamp', title: 'Watermark / page numbers', disabled: d, onClick: a.stamp },
        { icon: <Lock size={16} />, label: 'Password', title: 'Set or remove a password for saved copies', active: p.protectedDoc, disabled: d, onClick: a.security },
      ],
    },
  ];

  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));

  return (
    <aside className="tools-panel" aria-label="Tools">
      {sections.map((s) => {
        const expanded = open.includes(s.id);
        return (
          <section key={s.id} className={`acc${expanded ? ' open' : ''}`}>
            <h2>
              <button
                type="button"
                className="acc-head"
                aria-expanded={expanded}
                aria-controls={`acc-${s.id}`}
                id={`acc-head-${s.id}`}
                onClick={() => toggle(s.id)}
              >
                {s.icon}
                <span>{s.title}</span>
                <ChevronRight size={15} className="chev" />
              </button>
            </h2>
            <div id={`acc-${s.id}`} role="region" aria-labelledby={`acc-head-${s.id}`} className="acc-body">
              <div className="acc-inner">
                <div className="tool-grid">
                  {s.items.map((it) => (
                    <button
                      key={it.label}
                      type="button"
                      className={`tool-btn${it.active ? ' active' : ''}`}
                      title={it.title}
                      disabled={it.disabled}
                      tabIndex={expanded ? 0 : -1}
                      // Keep the text selection alive so "Highlight text" can read it.
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={it.onClick}
                    >
                      {it.icon}
                      <span>{it.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        );
      })}
    </aside>
  );
}
