import type { OcrPageText } from '../types';

// Optical character recognition with tesseract.js. Everything runs locally:
// the engine, its WebAssembly core and the English model are bundled with the
// app (see vite.config.ts) and only fetched the first time OCR is used.

const base = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}`, window.location.href).href;

export interface OcrLanguage {
  code: string; // tesseract language code, e.g. "eng"
  label: string;
  bundled: boolean;
}

export const BUNDLED_LANGUAGES: OcrLanguage[] = [{ code: 'eng', label: 'English', bundled: true }];

// Names for common tesseract language codes, used when you add your own data files.
const NAMES: Record<string, string> = {
  afr: 'Afrikaans', ara: 'Arabic', bul: 'Bulgarian', cat: 'Catalan', ces: 'Czech', chi_sim: 'Chinese (Simplified)',
  chi_tra: 'Chinese (Traditional)', dan: 'Danish', deu: 'German', ell: 'Greek', fin: 'Finnish', fra: 'French',
  heb: 'Hebrew', hin: 'Hindi', hrv: 'Croatian', hun: 'Hungarian', ind: 'Indonesian', ita: 'Italian', jpn: 'Japanese',
  kor: 'Korean', nld: 'Dutch', nor: 'Norwegian', pol: 'Polish', por: 'Portuguese', ron: 'Romanian', rus: 'Russian',
  slk: 'Slovak', spa: 'Spanish', srp: 'Serbian', swe: 'Swedish', tha: 'Thai', tur: 'Turkish', ukr: 'Ukrainian',
  vie: 'Vietnamese',
};

// -------------------------------------------------- user-supplied language data

// tesseract.js caches language files in IndexedDB (database "keyval-store",
// store "keyval", key "./<code>.traineddata", value = raw traineddata) and reads
// that cache before fetching anything. Language files you add are stored there,
// so the engine picks them up without any network access.
const DB = 'keyval-store';
const STORE = 'keyval';
const keyFor = (code: string) => `./${code}.traineddata`;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function listCustomLanguages(): Promise<OcrLanguage[]> {
  try {
    const keys = await store<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
    return keys.flatMap((k) => {
      const m = typeof k === 'string' ? /^\.\/([A-Za-z0-9_]+)\.traineddata$/.exec(k) : null;
      return m ? [{ code: m[1], label: NAMES[m[1]] ?? m[1], bundled: false }] : [];
    });
  } catch {
    return []; // IndexedDB unavailable (private mode, etc.)
  }
}

// Saves a `<code>.traineddata` (optionally `.gz`) file picked by the user.
export async function addCustomLanguage(file: File): Promise<OcrLanguage> {
  const m = /^([A-Za-z0-9_]{3,16})\.traineddata(\.gz)?$/.exec(file.name);
  if (!m) throw new Error('Choose a Tesseract language file named like "deu.traineddata" or "deu.traineddata.gz".');
  let data = new Uint8Array(await file.arrayBuffer());
  if (data[0] === 0x1f && data[1] === 0x8b) {
    data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  await store('readwrite', (s) => s.put(data, keyFor(m[1])));
  return { code: m[1], label: NAMES[m[1]] ?? m[1], bundled: false };
}

export const removeCustomLanguage = (code: string) => store('readwrite', (s) => s.delete(keyFor(code)));

// ------------------------------------------------------------------ engine

// WebAssembly SIMD feature test (same bytes wasm-feature-detect uses).
const hasSimd = () =>
  WebAssembly.validate(
    new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]),
  );

// Words below this confidence are dropped so misreads don't pollute search.
const MIN_CONFIDENCE = 25;

type Worker = {
  recognize(image: HTMLCanvasElement, options: object, output: object): Promise<{ data: Page }>;
  terminate(): Promise<unknown>;
};
type Bbox = { x0: number; y0: number; x1: number; y1: number };
type Page = {
  blocks:
    | {
        paragraphs: {
          lines: { bbox: Bbox; baseline: Bbox; words: { text: string; confidence: number; bbox: Bbox }[] }[];
        }[];
      }[]
    | null;
};

export class OcrEngine {
  private constructor(
    private worker: Worker,
    private progress: { current: (status: string, fraction: number) => void },
  ) {}

  static async create(languages: OcrLanguage[], onProgress: (status: string, fraction: number) => void): Promise<OcrEngine> {
    const progress = { current: onProgress };
    const mod = (await import('tesseract.js')) as unknown as { createWorker?: unknown; default?: { createWorker: unknown } };
    const createWorker = (mod.createWorker ?? mod.default?.createWorker) as (
      langs: string[],
      oem: number,
      options: object,
    ) => Promise<Worker>;
    // Plain language codes: custom ones are found in the IndexedDB cache (cacheMethod
    // "readOnly" reads it but never writes), bundled ones are fetched from ocr/lang/.
    const worker = await createWorker(languages.map((l) => l.code), 1 /* LSTM only */, {
      workerPath: base('ocr/worker.min.js'),
      corePath: base(`ocr/tesseract-core${hasSimd() ? '-simd' : ''}-lstm.wasm.js`),
      langPath: base('ocr/lang'),
      workerBlobURL: false,
      cacheMethod: 'readOnly',
      logger: (m: { status: string; progress: number }) => progress.current(m.status, m.progress),
    });
    return new OcrEngine(worker, progress);
  }

  onProgress(fn: (status: string, fraction: number) => void) {
    this.progress.current = fn;
  }

  // `k` is how many canvas pixels there are per PDF point; results are converted
  // back to PDF points in view space (origin top-left, as the page is displayed).
  async recognize(canvas: HTMLCanvasElement, k: number): Promise<OcrPageText> {
    const { data } = await this.worker.recognize(canvas, {}, { blocks: true });
    const lines: OcrPageText['lines'] = [];
    for (const block of data.blocks ?? []) {
      for (const para of block.paragraphs) {
        for (const line of para.lines) {
          const b = line.baseline;
          const lineH = (line.bbox.y1 - line.bbox.y0) / k;
          const baselineAt = (px: number) => {
            if (b && b.x1 !== b.x0) {
              const y = b.y0 + ((b.y1 - b.y0) * (px - b.x0)) / (b.x1 - b.x0);
              if (y >= line.bbox.y0 - 2 && y <= line.bbox.y1 + 2) return y / k;
            }
            return (line.bbox.y1 - 0.2 * (line.bbox.y1 - line.bbox.y0)) / k;
          };
          const words = line.words
            .filter((w) => w.text.trim() && w.confidence >= MIN_CONFIDENCE)
            .map((w) => ({
              text: w.text.trim(),
              x: w.bbox.x0 / k,
              w: (w.bbox.x1 - w.bbox.x0) / k,
              baseline: baselineAt(w.bbox.x0),
              size: Math.max(4, lineH * 0.85),
            }));
          if (words.length) lines.push(words);
        }
      }
    }
    return { lines };
  }

  terminate() {
    return this.worker.terminate();
  }
}
