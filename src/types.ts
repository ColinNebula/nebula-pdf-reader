export type Tool =
  | 'cursor'
  | 'highlight'
  | 'draw'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'text'
  | 'note'
  | 'edittext'
  | 'editimage'
  | 'redact';

// All annotation coordinates are in "view space": PDF points at scale 1,
// origin top-left of the page as displayed (i.e. after page rotation).
export type Annotation =
  | { id: string; type: 'highlight'; x: number; y: number; w: number; h: number; color: string }
  | {
      id: string;
      type: 'rect' | 'ellipse';
      x: number;
      y: number;
      w: number;
      h: number;
      color: string;
      width: number;
      fill: string | null;
    }
  | {
      id: string;
      type: 'line' | 'arrow';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
      width: number;
    }
  | { id: string; type: 'draw'; points: [number, number][]; color: string; width: number }
  | {
      id: string;
      type: 'text';
      x: number;
      y: number;
      w: number;
      h: number;
      text: string;
      size: number;
      color: string;
      bg: string | null;
    }
  | { id: string; type: 'image'; x: number; y: number; w: number; h: number; dataUrl: string }
  | { id: string; type: 'redact'; x: number; y: number; w: number; h: number }
  // Replaces a run of existing page text. (x, y, w, h) is the original text's
  // box; (ox, oy) its baseline origin. `text` is the new content.
  | {
      id: string;
      type: 'textedit';
      x: number;
      y: number;
      w: number;
      h: number;
      ox: number;
      oy: number;
      size: number;
      color: string;
      family: 'sans' | 'serif' | 'mono';
      bold: boolean;
      italic: boolean;
      original: string;
      nth: number; // which occurrence of `original` on the page (for identical strings)
      text: string;
      bg: string; // page colour behind the text, used to cover it if it can't be removed
    }
  // An existing image on the page that is moved, resized, replaced or removed.
  // (x, y, w, h) is where it should end up; (ox, oy, ow, oh) where it is now.
  | {
      id: string;
      type: 'imageedit';
      x: number;
      y: number;
      w: number;
      h: number;
      ox: number;
      oy: number;
      ow: number;
      oh: number;
      index: number; // which Do/inline-image operator on the page draws it
      mode: 'keep' | 'replace' | 'delete';
      dataUrl: string | null; // replacement image (mode 'replace')
      aspect: number; // replacement width / height
      crop: string; // pixels of the original image, for previews and as a fallback
      bg: string; // page colour behind the image, used by the preview and fallback cover
    };

export type AnnotationMap = Record<number, Annotation[]>;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DrawStyle {
  color: string;
  width: number;
  fontSize: number;
}

export interface Selection {
  page: number;
  id: string;
}

export const NOTE_BG = '#fff3a3';

// Text recognised by OCR, in view space (PDF points at scale 1, origin top-left
// of the page as displayed). One array of words per text line.
export interface OcrWord {
  text: string;
  x: number; // left edge
  w: number; // width of the word's box
  baseline: number; // y of the text baseline
  size: number; // font size
}

export interface OcrPageText {
  lines: OcrWord[][];
}
