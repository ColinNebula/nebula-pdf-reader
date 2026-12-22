import type { PDFDocument } from 'pdf-lib';
import { FontPool, type FontLoader, type FontStyle } from './fontPool';

// The Noto font files (woff script subsets) are emitted as separate assets
// and only fetched when some text actually needs them.
const files = import.meta.glob(
  '/node_modules/@fontsource/noto-{sans,serif,sans-mono}/files/*-{latin,latin-ext,greek,cyrillic,cyrillic-ext,vietnamese}-{400,700}-{normal,italic}.woff',
  { query: '?url', import: 'default' },
) as Record<string, () => Promise<string>>;

const PACKAGE: Record<FontStyle['family'], string> = {
  sans: 'noto-sans',
  serif: 'noto-serif',
  mono: 'noto-sans-mono',
};

export const loadFont: FontLoader = async (style, subset) => {
  const pkg = PACKAGE[style.family];
  const weight = style.bold ? 700 : 400;
  // Noto Sans Mono has no italic; fall back to upright.
  for (const slant of style.italic ? ['italic', 'normal'] : ['normal']) {
    const get = files[`/node_modules/@fontsource/${pkg}/files/${pkg}-${subset}-${weight}-${slant}.woff`];
    if (get) {
      const res = await fetch(await get());
      return new Uint8Array(await res.arrayBuffer());
    }
  }
  return null;
};

export const loadFontkit = () => import('@pdf-lib/fontkit');

export const newFontPool = (doc: PDFDocument) => new FontPool(doc, loadFont, loadFontkit);
