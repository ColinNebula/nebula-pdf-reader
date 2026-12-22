import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, FormInput, LayoutGrid, Loader2, Upload, DownloadCloud } from 'lucide-react';
import Toolbar, { type ToolbarProps } from './components/Toolbar';
import ToolsPanel from './components/ToolsPanel';
import PageView from './components/PageView';
import Thumbnail from './components/Thumbnail';
import FormsPanel from './components/FormsPanel';
import { SignatureDialog, StampDialog, type StampResult } from './components/Dialogs';
import { PasswordDialog, SecurityDialog } from './components/PasswordDialogs';
import OcrDialog, { type OcrOptions, type OcrProgress } from './components/OcrDialog';
import { BUNDLED_LANGUAGES, OcrEngine, addCustomLanguage, listCustomLanguages, removeCustomLanguage, type OcrLanguage } from './pdf/ocr';
import { IncorrectPassword, PasswordRequired, encryptBytes, openPdf, type OpenedPdf } from './pdf/security';
import { useHistory, type Snapshot } from './state/useHistory';
import { openPdfjs, rasterizePages, readPageSizes, renderPageCanvas, type PDFDocumentProxy, type PageSize } from './pdf/pdfjs';
import {
  addOcrText,
  addPageNumbers,
  addWatermark,
  bakeAnnotations,
  deletePages,
  duplicatePages,
  extractPages,
  fillFormFields,
  insertBlankPage,
  mergePdf,
  movePages,
  replacePagesWithImages,
  rotatePages,
  type FormValues,
  type PageOp,
} from './pdf/edit';
import { newId } from './pdf/geometry';
import { findTextAt, type TextEditAnnotation } from './pdf/textEdit';
import type { ImageBox, ImageEditAnnotation } from './pdf/imageEdit';
import { useLaunchFiles, usePwa } from './pwa';
import type { Annotation, AnnotationMap, OcrPageText, Selection, Tool } from './types';

interface LoadedPdf {
  doc: PDFDocumentProxy;
  sizes: PageSize[];
}

const DEFAULT_COLORS: Record<string, string> = {
  highlight: '#ffe600',
  draw: '#e03131',
  rect: '#e03131',
  ellipse: '#e03131',
  line: '#e03131',
  arrow: '#e03131',
  text: '#111111',
  note: '#111111',
};

const MIN_SCALE = 0.25;
const MAX_SCALE = 4;
const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// Most common colour among a few pixels just left of the text, as "#rrggbb".
function sampleColor(canvas: HTMLCanvasElement | null | undefined, scale: number, x: number, y: number) {
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return '#ffffff';
  const k = (canvas.width / (parseFloat(canvas.style.width) || canvas.width)) * scale;
  const counts = new Map<string, number>();
  for (const [dx, dy] of [[0, 0], [-3, 0], [-6, 0], [0, -2], [0, 2]]) {
    const px = Math.max(0, Math.min(canvas.width - 1, Math.round((x + dx) * k)));
    const py = Math.max(0, Math.min(canvas.height - 1, Math.round((y + dy) * k)));
    const [r, g, b, a] = ctx.getImageData(px, py, 1, 1).data;
    const hex = a ? '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('') : '#ffffff';
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

const readFile = async (f: File) => new Uint8Array(await f.arrayBuffer());

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Could not read that image.'));
    img.src = url;
  });
}

// Reads an image file as a PNG/JPEG data URL (PDFs can only embed those; other formats are converted).
async function fileToImageDataUrl(f: File) {
  let url = await fileToDataUrl(f);
  if (!/^data:image\/(png|jpeg)/.test(url)) {
    const img = await loadImage(url);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext('2d')!.drawImage(img, 0, 0);
    url = c.toDataURL('image/png');
  }
  return url;
}

// Pixels of the page canvas under `box` (view space), as a PNG data URL.
function cropCanvas(canvas: HTMLCanvasElement | null | undefined, scale: number, box: ImageBox) {
  if (!canvas) return '';
  const k = (canvas.width / (parseFloat(canvas.style.width) || canvas.width)) * scale;
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(box.w * k));
  out.height = Math.max(1, Math.round(box.h * k));
  out.getContext('2d')!.drawImage(canvas, box.x * k, box.y * k, box.w * k, box.h * k, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

const fileToDataUrl = (f: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(f);
  });

export default function App() {
  const hist = useHistory();
  const present = hist.present;
  const [fileName, setFileName] = useState('document.pdf');
  const [pdf, setPdf] = useState<LoadedPdf | null>(null);
  const [scale, setScale] = useState(1.25);
  const [current, setCurrent] = useState(0);
  const [pageSel, setPageSel] = useState<Set<number>>(new Set());
  const [tool, setToolState] = useState<Tool>('cursor');
  const [toolColors, setToolColors] = useState(DEFAULT_COLORS);
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [fontSize, setFontSize] = useState(14);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [editing, setEditing] = useState<Selection | null>(null);
  // A text edit that has been started but not yet changed; only enters the undo history once it differs from the original.
  type Draft = { page: number; a: TextEditAnnotation | ImageEditAnnotation };
  const [draft, setDraftState] = useState<Draft | null>(null);
  // Mirrors `draft` so handlers captured mid-drag still see the current value.
  const draftRef = useRef<Draft | null>(null);
  const setDraft = (d: Draft | null) => {
    draftRef.current = d;
    setDraftState(d);
  };
  const editHintShown = useRef(false);
  const imageHintShown = useRef(false);
  const [sideTab, setSideTab] = useState<'pages' | 'forms'>('pages');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<number[]>([]);
  const [hitIndex, setHitIndex] = useState(0);
  // The accordion tools panel on the left; open by default on wide windows.
  const [toolsOpen, setToolsOpen] = useState(() => {
    try {
      const v = localStorage.getItem('nebula.toolsPanel');
      return v === null ? window.innerWidth >= 1000 : v === '1';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('nebula.toolsPanel', toolsOpen ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  }, [toolsOpen]);
  const [dialog, setDialog] = useState<'stamp' | 'signature' | 'security' | 'ocr' | null>(null);
  const [ocrLanguages, setOcrLanguages] = useState<OcrLanguage[]>(BUNDLED_LANGUAGES);
  const [ocrRun, setOcrRun] = useState<OcrProgress | null>(null);
  const ocrCancelled = useRef(false);
  const ocrEngine = useRef<OcrEngine | null>(null);
  const ocrAbort = useRef<(() => void) | null>(null);
  // Password asked of the user for an encrypted PDF; resolves to null if they cancel.
  const [passwordAsk, setPasswordAsk] = useState<{ name: string; wrong: boolean; resolve: (pw: string | null) => void } | null>(null);
  // Password applied to downloaded copies (null = save unencrypted).
  const [exportPassword, setExportPassword] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState('');
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const viewerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const openInput = useRef<HTMLInputElement>(null);
  const mergeInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const dragPages = useRef<number[]>([]);
  const fitNext = useRef(true);
  const toastTimer = useRef<number>(undefined);

  const bytes = present?.bytes ?? null;
  const annotations = present?.annotations ?? {};
  const pageTotal = pdf?.sizes.length ?? 0;

  const say = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4500);
  }, []);

  // Runs an async action behind a busy overlay and reports failures.
  const run = useCallback(
    async (label: string, fn: () => Promise<void>) => {
      setBusy(label);
      try {
        await fn();
      } catch (e) {
        console.error(e);
        say(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy('');
      }
    },
    [say],
  );

  // ------------------------------------------------------- pdf.js document

  const docRef = useRef<PDFDocumentProxy | null>(null);

  useEffect(() => {
    if (!bytes) return;
    let cancelled = false;
    openPdfjs(bytes)
      .promise.then(async (doc) => {
        const sizes = await readPageSizes(doc);
        if (cancelled) return void doc.loadingTask.destroy();
        // Keep the previous document alive until pages have switched over to the new one.
        const old = docRef.current;
        docRef.current = doc;
        setPdf({ doc, sizes });
        setTimeout(() => old?.loadingTask.destroy(), 1000);
      })
      .catch((e) => !cancelled && say(`Could not display this PDF: ${e.message ?? e}`));
    return () => {
      cancelled = true;
    };
  }, [bytes, say]);

  // While the zoom is "fit to width" it follows the viewer's width (panel toggles, window resizes);
  // zooming by hand turns that off until the next fit.
  const autoFit = useRef(true);
  const fitWidth = useCallback(() => {
    const v = viewerRef.current;
    if (!v || !pdf) return;
    autoFit.current = true;
    setScale(clampScale((v.clientWidth - 64) / pdf.sizes[0].w));
  }, [pdf]);
  const zoomBy = useCallback((factor: number) => {
    autoFit.current = false;
    setScale((s) => clampScale(s * factor));
  }, []);

  // Re-fit after the tools panel opens or closes (the viewer's width changes).
  useEffect(() => {
    const t = window.setTimeout(() => autoFit.current && fitWidth(), 60);
    return () => window.clearTimeout(t);
  }, [toolsOpen, fitWidth]);

  useEffect(() => {
    let timer = 0;
    const refit = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => autoFit.current && fitWidth(), 120);
    };
    window.addEventListener('resize', refit);
    return () => {
      window.removeEventListener('resize', refit);
      window.clearTimeout(timer);
    };
  }, [fitWidth]);

  useEffect(() => {
    if (pdf && fitNext.current) {
      fitNext.current = false;
      fitWidth();
    }
    if (pdf) setCurrent((c) => Math.min(c, pdf.sizes.length - 1));
  }, [pdf, fitWidth]);

  // ------------------------------------------------------------ navigation

  const goTo = useCallback((i: number) => {
    const el = viewerRef.current?.querySelector<HTMLElement>(`[data-page="${i}"]`);
    if (el && viewerRef.current) viewerRef.current.scrollTo({ top: el.offsetTop - 16, behavior: 'smooth' });
    setCurrent(i);
  }, []);

  const onScroll = useCallback(() => {
    const v = viewerRef.current;
    if (!v) return;
    const mid = v.scrollTop + v.clientHeight / 2;
    let best = 0;
    v.querySelectorAll<HTMLElement>('[data-page]').forEach((el, i) => {
      if (el.offsetTop <= mid) best = i;
    });
    setCurrent(best);
  }, []);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    };
    v.addEventListener('wheel', wheel, { passive: false });
    return () => v.removeEventListener('wheel', wheel);
  }, [pdf]);

  // ---------------------------------------------------------------- search

  useEffect(() => {
    if (!pdf || !query.trim()) {
      setHits([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const q = query.trim().toLowerCase();
      const found: number[] = [];
      for (let i = 0; i < pdf.sizes.length && !cancelled; i++) {
        const tc = await (await pdf.doc.getPage(i + 1)).getTextContent();
        const text = tc.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? ' ' : '') : '')).join('');
        if (text.toLowerCase().includes(q)) found.push(i);
      }
      if (cancelled) return;
      setHits(found);
      setHitIndex(0);
      if (found.length) goTo(found[0]);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, pdf, goTo]);

  const stepHit = (d: number) => {
    if (!hits.length) return;
    const next = (hitIndex + d + hits.length) % hits.length;
    setHitIndex(next);
    goTo(hits[next]);
  };

  // ------------------------------------------------------- opening a file

  // Opens a PDF, asking for its password if it has one. Returns null if the user cancels.
  const openWithPrompt = useCallback(
    async (data: Uint8Array, name: string): Promise<OpenedPdf | null> => {
      let password: string | undefined;
      for (;;) {
        setBusy('Opening…');
        try {
          return await openPdf(data, password);
        } catch (e) {
          if (!(e instanceof PasswordRequired || e instanceof IncorrectPassword)) throw e;
          setBusy('');
          const entered = await new Promise<string | null>((resolve) =>
            setPasswordAsk({ name, wrong: e instanceof IncorrectPassword, resolve }),
          );
          setPasswordAsk(null);
          if (entered === null) return null;
          password = entered;
        } finally {
          setBusy('');
        }
      }
    },
    [],
  );

  const openBytes = useCallback(
    (original: Uint8Array, name: string) =>
      run('Opening…', async () => {
        const opened = await openWithPrompt(original, name);
        if (!opened) return;
        const data = opened.bytes;
        setExportPassword(opened.password);
        fitNext.current = true;
        setPdf(null);
        setCurrent(0);
        setPageSel(new Set());
        setSelection(null);
        setEditing(null);
        setQuery('');
        setToolState('cursor');
        setFileName(name);
        hist.reset({ bytes: data, annotations: {} });
      }),
    [run, hist.reset, openWithPrompt],
  );

  const openFile = async (f: File | undefined) => {
    if (!f) return;
    if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') return say('Please choose a PDF file.');
    openBytes(await readFile(f), f.name);
  };

  // -------------------------------------------------- annotation mutations

  const commitAnnotations = (fn: (m: AnnotationMap) => AnnotationMap) => {
    if (present) hist.commit({ bytes: present.bytes, annotations: fn(present.annotations) });
  };

  const addAnnotation = (page: number, a: Annotation) => {
    commitAnnotations((m) => ({ ...m, [page]: [...(m[page] ?? []), a] }));
    setSelection({ page, id: a.id });
  };

  const changeAnnotation = (page: number, a: Annotation) => {
    const d = draftRef.current;
    if (d && a.id === d.a.id) {
      if (a.type === 'textedit') return setDraft({ page, a });
      if (a.type === 'imageedit') {
        // First real change to a picked image: it joins the annotations as one undo step.
        setDraft(null);
        hist.setLive((m) => ({ ...m, [page]: [...(m[page] ?? []), a] }));
        return;
      }
    }
    hist.setLive((m) => ({ ...m, [page]: (m[page] ?? []).map((x) => (x.id === a.id ? a : x)) }));
  };

  const deleteAnnotation = (page: number, id: string) => {
    if (!annotations[page]?.some((x) => x.id === id)) return; // e.g. an unchanged draft
    commitAnnotations((m) => ({ ...m, [page]: (m[page] ?? []).filter((x) => x.id !== id) }));
    setSelection(null);
    setEditing(null);
  };

  const selected = useMemo(() => {
    if (!selection) return null;
    const found = (annotations[selection.page] ?? []).find((a) => a.id === selection.id);
    if (found) return found;
    return draft && draft.page === selection.page && draft.a.id === selection.id ? draft.a : null;
  }, [selection, annotations, draft]);

  const finishDraft = () => {
    const d = draftRef.current;
    if (!d || d.a.type !== 'textedit') return;
    setDraft(null);
    if (d.a.text !== d.a.original) addAnnotation(d.page, d.a);
  };

  const startTextEdit = async (page: number, x: number, y: number) => {
    if (!pdf || draftRef.current) return;
    const canvas = viewerRef.current?.querySelector<HTMLCanvasElement>(`[data-page="${page}"] .page-canvas canvas`);
    const a = await findTextAt(await pdf.doc.getPage(page + 1), x, y, newId(), (sx, sy) => sampleColor(canvas, scale, sx, sy));
    if (!a) return;
    setDraft({ page, a });
    setSelection(null);
    setEditing({ page, id: a.id });
  };

  const setTool = (t: Tool) => {
    if (t === 'edittext' && !editHintShown.current) {
      editHintShown.current = true;
      say('Click any text to edit it. Enter applies, Esc cancels.');
    }
    if (t === 'editimage' && !imageHintShown.current) {
      imageHintShown.current = true;
      say('Click an image to select it. Drag to move or resize; use Replace or Remove in the toolbar.');
    }
    if (draftRef.current?.a.type === 'imageedit') setDraft(null);
    setToolState(t);
    setSelection(null);
    setEditing(null);
  };

  // Selecting an existing image (without changing it yet) creates a draft; see changeAnnotation.
  const pickImage = (page: number, box: ImageBox) => {
    const existing = (annotations[page] ?? []).find((a) => a.type === 'imageedit' && a.index === box.index);
    if (existing) {
      setSelection({ page, id: existing.id });
      return setToolState('cursor');
    }
    const canvas = viewerRef.current?.querySelector<HTMLCanvasElement>(`[data-page="${page}"] .page-canvas canvas`);
    const a: ImageEditAnnotation = {
      id: newId(),
      type: 'imageedit',
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      ox: box.x,
      oy: box.y,
      ow: box.w,
      oh: box.h,
      index: box.index,
      mode: 'keep',
      dataUrl: null,
      aspect: box.w / box.h,
      crop: cropCanvas(canvas, scale, box),
      bg: sampleColor(canvas, scale, box.x - 3, box.y + box.h / 2),
    };
    setDraft({ page, a });
    setSelection({ page, id: a.id });
    setToolState('cursor');
  };

  const updateSelectedImage = (patch: Partial<ImageEditAnnotation>) => {
    if (!selected || !selection || selected.type !== 'imageedit') return;
    changeAnnotation(selection.page, { ...selected, ...patch });
    hist.endLive();
  };

  const replaceImageFile = async (f: File | undefined) => {
    if (!f) return;
    await run('Replacing image…', async () => {
      const dataUrl = await fileToImageDataUrl(f);
      const img = await loadImage(dataUrl);
      updateSelectedImage({ mode: 'replace', dataUrl, aspect: img.naturalWidth / img.naturalHeight });
    });
  };

  // Undo all edits to the selected image (restores the original).
  const resetSelectedImage = () => {
    if (!selection) return;
    if (draftRef.current?.a.id === selection.id) setDraft(null);
    else deleteAnnotation(selection.page, selection.id);
    setSelection(null);
  };

  // Delete key / button: removes a selected image from the page; other annotations are deleted.
  const deleteSelectedAnnotation = () => {
    if (!selection) return;
    if (selected?.type === 'imageedit') updateSelectedImage({ mode: 'delete' });
    else deleteAnnotation(selection.page, selection.id);
  };

  const setColor = (c: string) => {
    if (selected && selection) {
      if (selected.type === 'image' || selected.type === 'redact' || selected.type === 'imageedit') return;
      changeAnnotation(selection.page, { ...selected, color: c });
      hist.endLive();
    } else if (tool in DEFAULT_COLORS) setToolColors((p) => ({ ...p, [tool]: c }));
  };

  const setWidth = (w: number) => {
    if (selected && selection) {
      if (selected.type === 'text' || selected.type === 'textedit') changeAnnotation(selection.page, { ...selected, size: w });
      else if ('width' in selected) changeAnnotation(selection.page, { ...selected, width: w });
      else return;
      hist.endLive();
    } else if (tool === 'text' || tool === 'note') setFontSize(w);
    else setStrokeWidth(w);
  };

  const drawStyle = { color: toolColors[tool] ?? '#e03131', width: strokeWidth, fontSize };

  // ------------------------------------------------------------- page ops

  const targets = () => (pageSel.size ? [...pageSel].sort((a, b) => a - b) : [current]);

  // Applies a structural page operation and carries annotations to the new page indices.
  const commitStructural = (res: PageOp) => {
    const next: AnnotationMap = {};
    res.map.forEach((old, i) => {
      if (old !== null && annotations[old]?.length) next[i] = annotations[old];
    });
    hist.commit({ bytes: res.bytes, annotations: next });
    setSelection(null);
    return res.map;
  };

  const rotate = (delta: number) =>
    run('Rotating…', async () => {
      if (!present) return;
      const t = targets();
      // Annotations are stored in view space, so flatten them on pages whose orientation changes.
      const sub: AnnotationMap = {};
      const rest: AnnotationMap = { ...annotations };
      for (const i of t) {
        if (annotations[i]?.length) sub[i] = annotations[i];
        delete rest[i];
      }
      const flattened = Object.keys(sub).length;
      const base = flattened ? await bakeAnnotations(present.bytes, sub, say) : present.bytes;
      hist.commit({ bytes: await rotatePages(base, t, delta), annotations: rest });
      setSelection(null);
      if (flattened) say('Annotations on rotated pages were flattened into the page.');
    });

  const removePages = () =>
    run('Deleting…', async () => {
      if (!present) return;
      const t = targets();
      commitStructural(await deletePages(present.bytes, t));
      setPageSel(new Set());
    });

  const duplicate = () =>
    run('Duplicating…', async () => {
      if (!present) return;
      commitStructural(await duplicatePages(present.bytes, targets()));
      setPageSel(new Set());
    });

  const addBlank = () =>
    run('Inserting…', async () => {
      if (!present) return;
      const after = Math.max(...targets());
      commitStructural(await insertBlankPage(present.bytes, after));
      setPageSel(new Set([after + 1]));
      setTimeout(() => goTo(after + 1), 50);
    });

  const move = (to: number, indices: number[]) =>
    run('Moving…', async () => {
      if (!present) return;
      const map = commitStructural(await movePages(present.bytes, indices, to));
      const moved = new Set(indices.map((old) => map.indexOf(old)));
      setPageSel(moved);
    });

  const moveBy = (d: number) => {
    const t = targets();
    move(d < 0 ? t[0] - 1 : t[t.length - 1] + 2, t);
  };

  const merge = async (f: File | undefined) => {
    if (!f || !present) return;
    await run('Merging…', async () => {
      const opened = await openWithPrompt(await readFile(f), f.name);
      if (!opened) return;
      const other = opened.bytes;
      const before = pageTotal;
      commitStructural(await mergePdf(present.bytes, other, before));
      setTimeout(() => goTo(before), 100);
      say(`Appended ${f.name}.`);
    });
  };

  // Applies the export password, if one is set.
  const protect = (bytes: Uint8Array) => (exportPassword ? encryptBytes(bytes, exportPassword) : bytes);

  // Annotations are drawn into the file only when exporting; redactions are never exported as marks.
  const flatten = (snap: Snapshot) => bakeAnnotations(snap.bytes, snap.annotations, say);

  const extract = () =>
    run('Extracting…', async () => {
      if (!present) return;
      const t = targets();
      const out = await protect(await extractPages(await flatten(present), t));
      download(out, fileName.replace(/\.pdf$/i, '') + `-pages-${t[0] + 1}${t.length > 1 ? `-${t[t.length - 1] + 1}` : ''}.pdf`);
    });

  // ----------------------------------------------------------------- OCR

  const openOcr = async () => {
    setDialog('ocr');
    setOcrLanguages([...BUNDLED_LANGUAGES, ...(await listCustomLanguages())]);
  };

  const addOcrLanguage = async (f: File) => {
    try {
      const lang = await addCustomLanguage(f);
      setOcrLanguages([...BUNDLED_LANGUAGES, ...(await listCustomLanguages())]);
      say(`Added ${lang.label} OCR data.`);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    }
  };

  const removeOcrLanguage = async (code: string) => {
    await removeCustomLanguage(code);
    setOcrLanguages([...BUNDLED_LANGUAGES, ...(await listCustomLanguages())]);
  };

  const pageHasText = async (doc: PDFDocumentProxy, i: number) => {
    const tc = await (await doc.getPage(i + 1)).getTextContent();
    return tc.items.some((it) => 'str' in it && it.str.trim().length > 0);
  };

  // Recognizes the chosen pages, then adds the text to the PDF as one undoable step.
  const runOcr = async (opts: OcrOptions) => {
    if (!pdf || !present) return;
    const langs = ocrLanguages.filter((l) => opts.languages.includes(l.code));
    ocrCancelled.current = false;
    const results = new Map<number, OcrPageText>();
    let skipped = 0;
    // Cancelling kills the worker, which would leave a pending recognition hanging; race every step against this.
    const aborted = new Promise<never>((_, reject) => {
      ocrAbort.current = () => reject(new Error('cancelled'));
    });
    aborted.catch(() => {});
    const guard = <T,>(p: Promise<T>) => Promise.race([p, aborted]);
    try {
      setOcrRun({ status: 'loading the OCR engine…', fraction: 0, page: 1, total: opts.pages.length });
      const engine = await guard(OcrEngine.create(langs, (status, fraction) => setOcrRun((r) => r && { ...r, status, fraction })));
      ocrEngine.current = engine;
      for (const [n, i] of opts.pages.entries()) {
        if (ocrCancelled.current) break;
        setOcrRun((r) => r && { ...r, page: n + 1, status: 'preparing the page…', fraction: 0 });
        if (opts.skipText && (await guard(pageHasText(pdf.doc, i)))) {
          skipped++;
          continue;
        }
        const { canvas, k } = await guard(renderPageCanvas(pdf.doc, i));
        if (ocrCancelled.current) break;
        const text = await guard(engine.recognize(canvas, k));
        if (text.lines.length) results.set(i, text);
      }
      if (ocrCancelled.current) return say('OCR cancelled.');
      if (!results.size) return say(skipped ? `All ${skipped} page(s) already contain text.` : 'No text was recognised on the chosen pages.');
      setOcrRun((r) => r && { ...r, status: 'adding the text to the PDF…', fraction: 1 });
      hist.commit({ bytes: await addOcrText(present.bytes, results, say), annotations });
      say(`Added searchable text to ${results.size} page(s)${skipped ? `; ${skipped} already had text` : ''}.`);
    } catch (e) {
      if (ocrCancelled.current) say('OCR cancelled.');
      else {
        console.error(e);
        say(`OCR failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    } finally {
      await ocrEngine.current?.terminate().catch(() => {});
      ocrEngine.current = null;
      ocrAbort.current = null;
      setOcrRun(null);
      setDialog(null);
    }
  };

  const closeOcr = () => {
    if (ocrRun) {
      ocrCancelled.current = true;
      ocrAbort.current?.();
      ocrEngine.current?.terminate().catch(() => {});
    } else setDialog(null);
  };

  // ------------------------------------------------------------ stamping

  const stamp = (r: StampResult) => {
    setDialog(null);
    return run('Applying…', async () => {
      if (!present) return;
      const out = r.kind === 'watermark' ? await addWatermark(present.bytes, r.options, say) : await addPageNumbers(present.bytes, r.options, say);
      hist.commit({ bytes: out, annotations });
    });
  };

  // ------------------------------------------------------------- images

  const placeImage = async (dataUrl: string, maxW: number) => {
    const img = await loadImage(dataUrl);
    const size = pdf?.sizes[current];
    if (!size) return;
    const w = Math.min(maxW, img.naturalWidth, size.w - 40);
    const h = (w * img.naturalHeight) / img.naturalWidth;
    addAnnotation(current, { id: newId(), type: 'image', x: (size.w - w) / 2, y: (size.h - h) / 2, w, h, dataUrl });
    setToolState('cursor');
  };

  const addImageFile = async (f: File | undefined) => {
    if (!f) return;
    await run('Adding image…', async () => {
      await placeImage(await fileToImageDataUrl(f), 240);
    });
  };

  const highlightSelection = () => {
    const sel = window.getSelection();
    const root = viewerRef.current;
    if (!sel || sel.isCollapsed || !root) return say('Select some text in the document first.');
    const rects = [...sel.getRangeAt(0).getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    const added: { page: number; a: Annotation }[] = [];
    root.querySelectorAll<HTMLElement>('[data-page]').forEach((el) => {
      const pr = el.getBoundingClientRect();
      const page = Number(el.dataset.page);
      for (const r of rects) {
        const inside = r.left >= pr.left - 1 && r.right <= pr.right + 1 && r.top >= pr.top - 1 && r.bottom <= pr.bottom + 1;
        if (!inside) continue;
        added.push({
          page,
          a: {
            id: newId(),
            type: 'highlight',
            x: (r.left - pr.left) / scale,
            y: (r.top - pr.top) / scale,
            w: r.width / scale,
            h: r.height / scale,
            color: toolColors.highlight,
          },
        });
      }
    });
    if (!added.length) return say('Could not find the selected text on a page.');
    commitAnnotations((m) => {
      const next = { ...m };
      for (const { page, a } of added) next[page] = [...(next[page] ?? []), a];
      return next;
    });
    sel.removeAllRanges();
  };

  // ----------------------------------------------------------- redaction

  const redactCount = Object.values(annotations).reduce((n, l) => n + l.filter((a) => a.type === 'redact').length, 0);

  // Rasterizes every page that has redaction boxes, so the covered text and
  // graphics are removed from the file rather than merely hidden.
  const redactSnapshot = async (snap: Snapshot): Promise<Snapshot> => {
    const marks: AnnotationMap = {};
    const keep: AnnotationMap = {};
    const bake: AnnotationMap = {};
    for (const [k, list] of Object.entries(snap.annotations)) {
      const reds = list.filter((a) => a.type === 'redact');
      if (reds.length) {
        marks[+k] = reds;
        bake[+k] = list.filter((a) => a.type !== 'redact');
      } else keep[+k] = list;
    }
    const flat = await bakeAnnotations(snap.bytes, bake, say);
    const images = await rasterizePages(flat, Object.keys(marks).map(Number), (ctx, index, f) => {
      ctx.fillStyle = '#000';
      for (const a of marks[index]) if (a.type === 'redact') ctx.fillRect(a.x * f, a.y * f, a.w * f, a.h * f);
    });
    return { bytes: await replacePagesWithImages(flat, images), annotations: keep };
  };

  const applyRedactions = () =>
    run('Redacting…', async () => {
      if (!present || !redactCount) return;
      const ok = window.confirm(
        `Permanently redact ${redactCount} area(s)?\n\nAffected pages are converted to images (their text will no longer be selectable) and the original content is removed from the file. You can still undo this until you save.`,
      );
      if (!ok) return;
      hist.commit(await redactSnapshot(present));
      setSelection(null);
      say('Redactions applied.');
    });

  // ---------------------------------------------------------------- saving

  const save = () =>
    run('Saving…', async () => {
      if (!present) return;
      let snap = present;
      if (redactCount && window.confirm(`${redactCount} redaction box(es) haven't been applied yet, so the covered content would still be in the saved file.\n\nApply them now?`)) {
        snap = await redactSnapshot(snap);
        hist.commit(snap);
      }
      download(await protect(await flatten(snap)), fileName.replace(/\.pdf$/i, '') + '-edited.pdf');
    });

  const applyForm = (values: FormValues) =>
    run('Filling form…', async () => {
      if (!present) return;
      hist.commit({ bytes: await fillFormFields(present.bytes, values), annotations });
      say('Form updated.');
    });

  // ------------------------------------------------------------- shortcuts

  const latest = useRef({ save, deleteSel: () => {}, hist, goTo });
  latest.current = {
    save,
    hist,
    goTo,
    deleteSel: deleteSelectedAnnotation,
  };

  useEffect(() => {
    document.title = pdf ? `${fileName} — Nebula PDF` : 'Nebula PDF';
  }, [pdf, fileName]);

  // ------------------------------------------------------------------ PWA

  const pwa = usePwa();
  const openFileRef = useRef(openFile);
  openFileRef.current = openFile;
  useLaunchFiles(useCallback((f: File) => void openFileRef.current(f), []));

  // Warn before closing the tab/window with unsaved edits.
  useEffect(() => {
    if (!hist.canUndo) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hist.canUndo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 's') {
        e.preventDefault();
        latest.current.save();
      } else if (mod && k === 'o') {
        e.preventDefault();
        openInput.current?.click();
      } else if (mod && k === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (mod && (k === '=' || k === '+')) {
        e.preventDefault();
        zoomBy(1.2);
      } else if (mod && k === '-') {
        e.preventDefault();
        zoomBy(1 / 1.2);
      } else if (!typing && mod && k === 'z') {
        e.preventDefault();
        e.shiftKey ? latest.current.hist.redo() : latest.current.hist.undo();
      } else if (!typing && mod && k === 'y') {
        e.preventDefault();
        latest.current.hist.redo();
      } else if (!typing && (k === 'delete' || k === 'backspace')) {
        latest.current.deleteSel();
      } else if (!typing && k === 'escape') {
        setToolState('cursor');
        setSelection(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // --------------------------------------------------------------- render

  const t = pageSel.size ? [...pageSel].sort((a, b) => a - b) : [current];
  const toolbarProps: ToolbarProps = {
    hasDoc: !!pdf,
    tool,
    setTool,
    canUndo: hist.canUndo,
    canRedo: hist.canRedo,
    scale,
    query,
    setQuery,
    hitCount: hits.length,
    hitIndex,
    stepHit,
    selected,
    toolColor: drawStyle.color,
    style: drawStyle,
    redactCount,
    pageSelectionSize: pageSel.size,
    canMoveUp: t[0] > 0,
    canMoveDown: t[t.length - 1] < pageTotal - 1,
    searchRef,
    protectedDoc: !!exportPassword,
    canInstall: pwa.canInstall,
    onInstall: pwa.install,
    actions: {
      open: () => openInput.current?.click(),
      save,
      merge: () => mergeInput.current?.click(),
      undo: hist.undo,
      redo: hist.redo,
      zoom: (d) => zoomBy(d > 0 ? 1.2 : 1 / 1.2),
      fit: fitWidth,
      rotate,
      remove: removePages,
      duplicate,
      blank: addBlank,
      move: moveBy,
      extract,
      highlightSelection,
      addImage: () => imageInput.current?.click(),
      signature: () => setDialog('signature'),
      applyRedactions,
      stamp: () => setDialog('stamp'),
      security: () => setDialog('security'),
      ocr: openOcr,
      setColor,
      setWidth,
      deleteSelected: deleteSelectedAnnotation,
      replaceImage: () => replaceInput.current?.click(),
      removeImage: () => updateSelectedImage({ mode: 'delete' }),
      resetImage: resetSelectedImage,
    },
    toolsOpen,
    onToggleTools: () => setToolsOpen((o) => !o),
  };

  return (
    <div
      className="app"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragOver(false);
        openFile(e.dataTransfer.files[0]);
      }}
    >
      <Toolbar {...toolbarProps} />
      <input ref={openInput} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { openFile(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={mergeInput} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { merge(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={replaceInput} type="file" accept="image/*" hidden onChange={(e) => { replaceImageFile(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={imageInput} type="file" accept="image/*" hidden onChange={(e) => { addImageFile(e.target.files?.[0]); e.target.value = ''; }} />

      <div className="main">
        {toolsOpen && <ToolsPanel {...toolbarProps} />}
        {pdf && present && (
          <aside className="sidebar">
            <div className="tabs">
              <button className={sideTab === 'pages' ? 'active' : ''} onClick={() => setSideTab('pages')}>
                <LayoutGrid size={14} /> Pages
              </button>
              <button className={sideTab === 'forms' ? 'active' : ''} onClick={() => setSideTab('forms')}>
                <FormInput size={14} /> Forms
              </button>
            </div>
            {sideTab === 'pages' ? (
              <div className="thumbs" onDragLeave={() => setDropTarget(null)}>
                {pdf.sizes.map((s, i) => (
                  <Thumbnail
                    key={i}
                    pdf={pdf.doc}
                    index={i}
                    width={s.w}
                    height={s.h}
                    selected={pageSel.has(i)}
                    current={current === i}
                    dropBefore={dropTarget === i}
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey) {
                        setPageSel((p) => {
                          const n = new Set(p);
                          n.has(i) ? n.delete(i) : n.add(i);
                          return n;
                        });
                      } else if (e.shiftKey) {
                        const [a, b] = [Math.min(current, i), Math.max(current, i)];
                        setPageSel(new Set(Array.from({ length: b - a + 1 }, (_, k) => a + k)));
                      } else setPageSel(new Set([i]));
                      goTo(i);
                    }}
                    onDragStart={(e) => {
                      const group = pageSel.has(i) ? [...pageSel] : [i];
                      if (!pageSel.has(i)) setPageSel(new Set([i]));
                      dragPages.current = group;
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', 'pages');
                    }}
                    onDragOver={(e) => {
                      if (!dragPages.current.length) return;
                      e.preventDefault();
                      const r = e.currentTarget.getBoundingClientRect();
                      setDropTarget(e.clientY < r.top + r.height / 2 ? i : i + 1);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const to = dropTarget ?? i;
                      const group = dragPages.current;
                      dragPages.current = [];
                      setDropTarget(null);
                      if (group.length) move(to, group);
                    }}
                  />
                ))}
                <div
                  className={`thumb-end${dropTarget === pageTotal ? ' drop-before' : ''}`}
                  onDragOver={(e) => {
                    if (!dragPages.current.length) return;
                    e.preventDefault();
                    setDropTarget(pageTotal);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const group = dragPages.current;
                    dragPages.current = [];
                    setDropTarget(null);
                    if (group.length) move(pageTotal, group);
                  }}
                />
              </div>
            ) : (
              bytes && <FormsPanel bytes={bytes} onApply={applyForm} />
            )}
          </aside>
        )}

        <div className="viewer" ref={viewerRef} onScroll={onScroll}>
          {pdf && present ? (
            <div className="pages">
              {pdf.sizes.map((s, i) => (
                <PageView
                  key={i}
                  pdf={pdf.doc}
                  index={i}
                  width={s.w}
                  height={s.h}
                  scale={scale}
                  annotations={draft?.page === i ? [...(annotations[i] ?? []), draft.a] : (annotations[i] ?? [])}
                  tool={tool}
                  style={drawStyle}
                  selectedId={selection?.page === i ? selection.id : null}
                  editingId={editing?.page === i ? editing.id : null}
                  query={query}
                  onSelect={(id) => {
                    setSelection(id ? { page: i, id } : null);
                    if (!id) setEditing(null);
                  }}
                  onCreate={(a) => addAnnotation(i, a)}
                  onChange={(a) => changeAnnotation(i, a)}
                  onChangeEnd={hist.endLive}
                  onEdit={(id) => {
                    if (!id) finishDraft();
                    setEditing(id ? { page: i, id } : null);
                  }}
                  onDelete={(id) => deleteAnnotation(i, id)}
                  onToolDone={() => setToolState('cursor')}
                  onTextClick={(x, y) => startTextEdit(i, x, y)}
                  onImagePick={(box) => pickImage(i, box)}
                />
              ))}
            </div>
          ) : bytes ? (
            <div className="empty"><Loader2 className="spin" size={28} /></div>
          ) : (
            <div className="empty">
              <img className="empty-logo" src={`${import.meta.env.BASE_URL}nebula-pdf.png`} alt="" />
              <h1>Nebula PDF</h1>
              <p>Read, annotate, reorganize, sign and redact PDFs — entirely in your browser.</p>
              <button className="primary big" onClick={() => openInput.current?.click()}>
                <Upload size={18} /> Open a PDF
              </button>
              <small>or drop a file anywhere</small>
              {pwa.canInstall && (
                <button className="link" onClick={pwa.install}>
                  <DownloadCloud size={15} /> Install as an app
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {pdf && (
        <footer className="statusbar">
          <span>
            {fileName}
            {exportPassword && (
              <span className="lock-badge" title="Saved copies are password-protected">
                <Lock size={12} /> Password-protected
              </span>
            )}
          </span>
          <span>
            Page {current + 1} of {pageTotal}
          </span>
        </footer>
      )}
      {dialog === 'stamp' && <StampDialog onClose={() => setDialog(null)} onApply={stamp} />}
      {dialog === 'ocr' && (
        <OcrDialog
          pageCount={pageTotal}
          current={current}
          selected={[...pageSel].sort((a, b) => a - b)}
          languages={ocrLanguages}
          progress={ocrRun}
          onAddLanguage={addOcrLanguage}
          onRemoveLanguage={removeOcrLanguage}
          onStart={runOcr}
          onClose={closeOcr}
        />
      )}
      {dialog === 'security' && (
        <SecurityDialog
          active={!!exportPassword}
          onClose={() => setDialog(null)}
          onApply={(pw) => {
            setExportPassword(pw);
            setDialog(null);
            say(pw ? 'Saved and extracted files will be password-protected.' : 'Saved files will no longer be password-protected.');
          }}
        />
      )}
      {passwordAsk && (
        <PasswordDialog
          name={passwordAsk.name}
          wrong={passwordAsk.wrong}
          onSubmit={(pw) => passwordAsk.resolve(pw)}
          onCancel={() => passwordAsk.resolve(null)}
        />
      )}
      {dialog === 'signature' && (
        <SignatureDialog
          onClose={() => setDialog(null)}
          onUse={(url) => {
            setDialog(null);
            run('Placing…', () => placeImage(url, 160));
          }}
        />
      )}
      {busy && (
        <div className="busy">
          <Loader2 className="spin" size={20} /> {busy}
        </div>
      )}
      {(pwa.needRefresh || pwa.offlineReady) && (
        <div className="update-banner">
          {pwa.needRefresh ? (
            <>
              <span>A new version is available.{hist.canUndo ? ' Save your work first — reloading discards unsaved edits.' : ''}</span>
              <button className="primary" onClick={pwa.update}>Reload</button>
            </>
          ) : (
            <>
              <span>Ready to work offline.</span>
              <button onClick={pwa.dismissOffline}>OK</button>
            </>
          )}
        </div>
      )}
      {toast && <div className="toast" onClick={() => setToast('')}>{toast}</div>}
      {dragOver && <div className="drop-overlay">Drop a PDF to open it</div>}
    </div>
  );
}
