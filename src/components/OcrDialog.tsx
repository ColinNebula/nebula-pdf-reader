import { useRef, useState } from 'react';
import { Languages, Plus, X } from 'lucide-react';
import { Modal } from './Dialogs';
import type { OcrLanguage } from '../pdf/ocr';

export interface OcrOptions {
  pages: number[]; // zero-based
  languages: string[]; // language codes
  skipText: boolean;
}

export interface OcrProgress {
  status: string;
  fraction: number; // progress of the current step, 0..1
  page: number; // 1-based index within the pages being processed
  total: number;
}

interface Props {
  pageCount: number;
  current: number;
  selected: number[];
  languages: OcrLanguage[];
  progress: OcrProgress | null;
  onAddLanguage: (file: File) => void;
  onRemoveLanguage: (code: string) => void;
  onStart: (options: OcrOptions) => void;
  onClose: () => void; // closes the dialog, or cancels a run in progress
}

export default function OcrDialog(p: Props) {
  const [scope, setScope] = useState<'current' | 'selected' | 'all'>(p.selected.length > 1 ? 'selected' : 'current');
  const [codes, setCodes] = useState<string[]>(['eng']);
  const [skipText, setSkipText] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const running = p.progress !== null;

  const pages = scope === 'all' ? Array.from({ length: p.pageCount }, (_, i) => i) : scope === 'selected' ? p.selected : [p.current];
  const toggle = (code: string) => setCodes((c) => (c.includes(code) ? c.filter((x) => x !== code) : [...c, code]));

  return (
    <Modal title="Recognize text (OCR)" onClose={p.onClose}>
      {running ? (
        <div className="ocr-progress">
          <p>
            Page {p.progress!.page} of {p.progress!.total}: {p.progress!.status}
          </p>
          <div className="bar">
            <div style={{ width: `${Math.round(((p.progress!.page - 1 + p.progress!.fraction) / p.progress!.total) * 100)}%` }} />
          </div>
          <div className="modal-actions">
            <button onClick={p.onClose}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <p className="hint" style={{ padding: 0, margin: '0 0 12px' }}>
            Adds an invisible text layer to scanned pages so they can be searched, selected and copied. The pages look exactly the same. Recognition runs
            entirely on this device.
          </p>

          <fieldset className="ocr-group">
            <legend>Pages</legend>
            <label><input type="radio" checked={scope === 'current'} onChange={() => setScope('current')} /> This page ({p.current + 1})</label>
            {p.selected.length > 1 && (
              <label><input type="radio" checked={scope === 'selected'} onChange={() => setScope('selected')} /> Selected pages ({p.selected.length})</label>
            )}
            <label><input type="radio" checked={scope === 'all'} onChange={() => setScope('all')} /> All pages ({p.pageCount})</label>
          </fieldset>

          <fieldset className="ocr-group">
            <legend><Languages size={13} style={{ verticalAlign: '-2px' }} /> Language</legend>
            {p.languages.map((l) => (
              <label key={l.code} className="ocr-lang">
                <input type="checkbox" checked={codes.includes(l.code)} onChange={() => toggle(l.code)} />
                <span>{l.label}</span>
                {!l.bundled && (
                  <button
                    type="button"
                    className="btn"
                    title="Remove this language"
                    onClick={() => {
                      setCodes((c) => c.filter((x) => x !== l.code));
                      p.onRemoveLanguage(l.code);
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </label>
            ))}
            <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
              <Plus size={14} /> Add language file…
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".traineddata,.gz"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) p.onAddLanguage(f);
                e.target.value = '';
              }}
            />
            <p className="hint" style={{ padding: 0, margin: '6px 0 0' }}>
              English is built in. For other languages, add a Tesseract <code>.traineddata</code> file (for example from the tessdata_fast project); it is stored only in this browser.
            </p>
          </fieldset>

          <label className="ocr-check">
            <input type="checkbox" checked={skipText} onChange={(e) => setSkipText(e.target.checked)} /> Skip pages that already contain text
          </label>

          <div className="modal-actions">
            <button onClick={p.onClose}>Close</button>
            <button className="primary" disabled={!codes.length || !pages.length} onClick={() => p.onStart({ pages, languages: codes, skipText })}>
              Start OCR
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
