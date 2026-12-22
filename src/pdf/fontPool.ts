import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib';

// Text for stamps, text boxes and edited text uses the PDF's built-in
// Helvetica / Times / Courier when every character fits their (Latin-1)
// character set, which keeps files small. As soon as a character falls
// outside it, the whole string switches to embedded Noto fonts, which cover
// Latin Extended, Greek, Cyrillic and Vietnamese. Only the glyphs actually
// used are embedded (subsetting). Anything still missing becomes "?" and is
// reported so the user knows.

export type FontFamily = 'sans' | 'serif' | 'mono';

export interface FontStyle {
  family: FontFamily;
  bold: boolean;
  italic: boolean;
}

export const SUBSETS = ['latin', 'latin-ext', 'greek', 'cyrillic', 'cyrillic-ext', 'vietnamese'] as const;
export type Subset = (typeof SUBSETS)[number];

// Returns the font file for one script subset, or null if there is none.
export type FontLoader = (style: FontStyle, subset: Subset) => Promise<Uint8Array | null>;

// Code points each subset file can contain (same ranges the font packages publish).
const RANGES: Record<Subset, [number, number][]> = {
  latin: [[0x0, 0xff], [0x131, 0x131], [0x152, 0x153], [0x2bb, 0x2bc], [0x2c6, 0x2c6], [0x2da, 0x2da], [0x2dc, 0x2dc], [0x304, 0x304], [0x308, 0x308], [0x329, 0x329], [0x2000, 0x206f], [0x20ac, 0x20ac], [0x2122, 0x2122], [0x2191, 0x2191], [0x2193, 0x2193], [0x2212, 0x2212], [0x2215, 0x2215], [0xfeff, 0xfeff], [0xfffd, 0xfffd]],
  'latin-ext': [[0x100, 0x2ba], [0x2bd, 0x2c5], [0x2c7, 0x2cc], [0x2ce, 0x2d7], [0x2dd, 0x2ff], [0x304, 0x304], [0x308, 0x308], [0x329, 0x329], [0x1d00, 0x1dbf], [0x1e00, 0x1e9f], [0x1ef2, 0x1eff], [0x2020, 0x2020], [0x20a0, 0x20ab], [0x20ad, 0x20c0], [0x2113, 0x2113], [0x2c60, 0x2c7f], [0xa720, 0xa7ff]],
  greek: [[0x370, 0x377], [0x37a, 0x37f], [0x384, 0x38a], [0x38c, 0x38c], [0x38e, 0x3a1], [0x3a3, 0x3ff]],
  cyrillic: [[0x301, 0x301], [0x400, 0x45f], [0x490, 0x491], [0x4b0, 0x4b1], [0x2116, 0x2116]],
  'cyrillic-ext': [[0x460, 0x52f], [0x1c80, 0x1c88], [0x20b4, 0x20b4], [0x2de0, 0x2dff], [0xa640, 0xa69f], [0xfe2e, 0xfe2f]],
  vietnamese: [[0x102, 0x103], [0x110, 0x111], [0x128, 0x129], [0x168, 0x169], [0x1a0, 0x1a1], [0x1af, 0x1b0], [0x300, 0x301], [0x303, 0x304], [0x308, 0x309], [0x323, 0x323], [0x329, 0x329], [0x1ea0, 0x1ef9], [0x20ab, 0x20ab]],
};

const inRange = (cp: number, subset: Subset) => RANGES[subset].some(([a, b]) => cp >= a && cp <= b);

const STANDARD = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
};

export interface Glyph {
  ch: string; // one code point
  font: PDFFont;
}

// Invisible characters that need no glyph.
const isInvisible = (cp: number) => cp < 0x20 || (cp >= 0x7f && cp < 0xa0) || (cp >= 0x200b && cp <= 0x200f) || cp === 0xfeff;

export class FontPool {
  // Characters that no bundled font could draw (drawn as "?").
  readonly missing = new Set<string>();
  private standardFonts = new Map<string, PDFFont>();
  private customFonts = new Map<string, Promise<PDFFont | null>>();
  private charSets = new WeakMap<PDFFont, Set<number>>();
  private kitRegistered = false;

  private doc: PDFDocument;
  private loadFont: FontLoader;
  private loadKit: () => Promise<unknown>;

  // `loadKit` returns the fontkit module (lazily, so it stays out of the main bundle).
  constructor(doc: PDFDocument, loadFont: FontLoader, loadKit: () => Promise<unknown>) {
    this.doc = doc;
    this.loadFont = loadFont;
    this.loadKit = loadKit;
  }

  private async standard(style: FontStyle) {
    const name = STANDARD[style.family][(style.bold ? 1 : 0) + (style.italic ? 2 : 0)];
    let font = this.standardFonts.get(name);
    if (!font) {
      font = await this.doc.embedFont(name);
      this.standardFonts.set(name, font);
    }
    return font;
  }

  private charSet(font: PDFFont) {
    let set = this.charSets.get(font);
    if (!set) {
      set = new Set(font.getCharacterSet());
      this.charSets.set(font, set);
    }
    return set;
  }

  private custom(style: FontStyle, subset: Subset) {
    const key = `${style.family}-${style.bold}-${style.italic}-${subset}`;
    let p = this.customFonts.get(key);
    if (!p) {
      p = (async () => {
        const file = await this.loadFont(style, subset);
        if (!file) return null;
        // PDFs can only embed raw TrueType/OpenType data, not WOFF.
        const bytes = await woffToSfnt(file);
        if (!this.kitRegistered) {
          const kit = (await this.loadKit()) as { default?: unknown };
          this.doc.registerFontkit((kit.default ?? kit) as never);
          this.kitRegistered = true;
        }
        return this.doc.embedFont(bytes, { subset: false });
      })();
      this.customFonts.set(key, p);
    }
    return p;
  }

  // Call once drawing is finished, right before saving. fontkit shares glyph
  // objects between calls, and laying out text with combining marks (for
  // example Greek accents) clears their `codePoints`. pdf-lib reads those later
  // to build the ToUnicode map used for copy/paste and search, so restore them.
  async finalize() {
    type Kit = { characterSet: number[]; glyphForCodePoint(cp: number): { id: number } };
    type Cached = { id: number; codePoints: number[] };
    for (const p of this.customFonts.values()) {
      const embedder = ((await p) as unknown as { embedder?: { font: Kit; glyphCache: { access(): Cached[] } } } | null)?.embedder;
      if (!embedder) continue;
      const byId = new Map(embedder.glyphCache.access().map((g) => [g.id, g]));
      const done = new Set<number>();
      for (const cp of embedder.font.characterSet) {
        const id = embedder.font.glyphForCodePoint(cp).id;
        const glyph = byId.get(id);
        if (glyph && !done.has(id)) {
          glyph.codePoints = [cp];
          done.add(id);
        }
      }
    }
  }

  // Picks the font for every character of `text`.
  async resolve(text: string, style: FontStyle): Promise<Glyph[]> {
    const chars = [...text.replace(/\t/g, '  ')];
    const std = await this.standard(style);
    const stdSet = this.charSet(std);
    if (chars.every((c) => c === '\n' || stdSet.has(c.codePointAt(0)!))) return chars.map((ch) => ({ ch, font: std }));

    const out: Glyph[] = [];
    for (const ch of chars) {
      const cp = ch.codePointAt(0)!;
      if (ch === '\n') {
        out.push({ ch, font: std });
        continue;
      }
      if (isInvisible(cp)) continue;
      const font = await this.fontFor(cp, style);
      if (font) out.push({ ch, font });
      else {
        this.missing.add(ch);
        const q = await this.fontFor(0x3f, style);
        out.push({ ch: '?', font: q ?? std });
      }
    }
    return out;
  }

  private async fontFor(cp: number, style: FontStyle): Promise<PDFFont | null> {
    for (const subset of SUBSETS) {
      if (!inRange(cp, subset)) continue;
      const font = await this.custom(style, subset);
      if (font && this.charSet(font).has(cp)) return font;
    }
    return null;
  }
}

// ------------------------------------------------------------ measuring/wrapping

interface Run {
  text: string;
  font: PDFFont;
}

export function toRuns(glyphs: Glyph[]): Run[] {
  const runs: Run[] = [];
  for (const g of glyphs) {
    const last = runs[runs.length - 1];
    if (last && last.font === g.font) last.text += g.ch;
    else runs.push({ text: g.ch, font: g.font });
  }
  return runs;
}

export const widthOf = (glyphs: Glyph[], size: number) =>
  toRuns(glyphs).reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, size), 0);

// Greedy word wrap; explicit newlines start a new line.
export function wrapGlyphs(glyphs: Glyph[], size: number, maxW: number): Glyph[][] {
  const lines: Glyph[][] = [];
  let para: Glyph[] = [];
  const flush = () => {
    let line: Glyph[] = [];
    let word: Glyph[] = [];
    const words: { glyphs: Glyph[]; space: Glyph | null }[] = [];
    for (const g of para) {
      if (g.ch === ' ') {
        words.push({ glyphs: word, space: g });
        word = [];
      } else word.push(g);
    }
    words.push({ glyphs: word, space: null });
    let pendingSpace: Glyph | null = null;
    for (const w of words) {
      const candidate = line.length || pendingSpace ? [...line, ...(pendingSpace ? [pendingSpace] : []), ...w.glyphs] : [...w.glyphs];
      if (!line.length || widthOf(candidate, size) <= maxW) line = candidate;
      else {
        lines.push(line);
        line = [...w.glyphs];
      }
      pendingSpace = w.space;
    }
    lines.push(line);
    para = [];
  };
  for (const g of glyphs) {
    if (g.ch === '\n') flush();
    else para.push(g);
  }
  flush();
  return lines;
}

// ----------------------------------------------------------- WOFF -> TrueType

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Converts a WOFF 1.0 font back to the plain sfnt (TrueType/OpenType) layout
// that PDF viewers expect. Data that already is sfnt is returned unchanged.
export async function woffToSfnt(woff: Uint8Array): Promise<Uint8Array> {
  const view = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
  if (view.getUint32(0) !== 0x774f4646) return woff; // not "wOFF"
  const flavor = view.getUint32(4);
  const numTables = view.getUint16(12);

  const tables: { tag: number; checksum: number; data: Uint8Array }[] = [];
  for (let i = 0; i < numTables; i++) {
    const at = 44 + i * 20;
    const offset = view.getUint32(at + 4);
    const compLength = view.getUint32(at + 8);
    const origLength = view.getUint32(at + 12);
    const raw = woff.subarray(offset, offset + compLength);
    tables.push({
      tag: view.getUint32(at),
      checksum: view.getUint32(at + 16),
      data: compLength < origLength ? await inflate(raw) : raw,
    });
  }
  tables.sort((a, b) => a.tag - b.tag);

  const headerSize = 12 + 16 * numTables;
  const total = tables.reduce((n, t) => n + ((t.data.length + 3) & ~3), headerSize);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  const entrySelector = Math.floor(Math.log2(numTables));
  const searchRange = 16 * 2 ** entrySelector;
  dv.setUint32(0, flavor);
  dv.setUint16(4, numTables);
  dv.setUint16(6, searchRange);
  dv.setUint16(8, entrySelector);
  dv.setUint16(10, numTables * 16 - searchRange);
  let offset = headerSize;
  tables.forEach((t, i) => {
    const rec = 12 + i * 16;
    dv.setUint32(rec, t.tag);
    dv.setUint32(rec + 4, t.checksum);
    dv.setUint32(rec + 8, offset);
    dv.setUint32(rec + 12, t.data.length);
    out.set(t.data, offset);
    offset += (t.data.length + 3) & ~3;
  });
  return out;
}
