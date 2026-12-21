// Pure helpers for editing existing PDF text. No PDF library imports, so this
// module can be tested directly in Node.
//
// Strategy: pdf.js tells us which text-showing operators draw which text
// (and how wide they are); we then rewrite the raw content stream so those
// operators no longer paint anything but still advance the text position by
// the same amount, so neighbouring text does not move.

export interface ShowOp {
  text: string; // Unicode text drawn by this operator
  advance: number; // horizontal advance in 1/1000 text-space units
  color: string; // fill colour in effect, "#rrggbb"
  nested: boolean; // drawn inside a Form XObject (not in the page's own stream)
}

export interface OpList {
  fnArray: number[];
  argsArray: unknown[];
}

export interface OpCodes {
  showText: number;
  save: number;
  restore: number;
  setFillRGBColor: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
}

interface Glyph {
  unicode?: string;
  width?: number;
}

export function extractShowOps(list: OpList, op: OpCodes): ShowOp[] {
  const out: ShowOp[] = [];
  const stack: string[] = [];
  let color = '#000000';
  let depth = 0;
  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i] as unknown[] | null;
    if (fn === op.save) stack.push(color);
    else if (fn === op.restore) color = stack.pop() ?? color;
    else if (fn === op.paintFormXObjectBegin) depth++;
    else if (fn === op.paintFormXObjectEnd) depth = Math.max(0, depth - 1);
    else if (fn === op.setFillRGBColor) {
      if (typeof args?.[0] === 'string') color = args[0];
    } else if (fn === op.showText) {
      let text = '';
      let advance = 0;
      for (const g of ((args?.[0] as (Glyph | number)[]) ?? [])) {
        if (typeof g === 'number') advance -= g;
        else {
          text += g.unicode ?? '';
          advance += g.width ?? 0;
        }
      }
      out.push({ text, advance, color, nested: depth > 0 });
    }
  });
  return out;
}

export const normalize = (s: string) => s.normalize('NFKC').replace(/\s+/g, '');

// Maps each text item (as reported by getTextContent) to the run of show
// operators that produced it, or null if no confident match was found.
export function alignItems(itemStrings: string[], ops: ShowOp[]): (number[] | null)[] {
  const norm = ops.map((o) => normalize(o.text));
  const result: (number[] | null)[] = [];
  let p = 0;
  for (const str of itemStrings) {
    const target = normalize(str);
    let found: number[] | null = null;
    if (target) {
      for (let start = p; start < ops.length && start < p + 64 && !found; start++) {
        let acc = '';
        for (let q = start; q < ops.length; q++) {
          acc += norm[q];
          if (acc === target) {
            found = Array.from({ length: q - start + 1 }, (_, k) => start + k);
            break;
          }
          if (!target.startsWith(acc)) break;
        }
      }
    }
    result.push(found);
    if (found) p = found[found.length - 1] + 1;
  }
  return result;
}

// ------------------------------------------------------------ raw tokenizer

export interface ShowToken {
  kind: 'Tj' | 'TJ' | "'" | '"';
  start: number; // first operand
  end: number; // just past the operator
  operands: string[];
}

const isWs = (c: string) => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
const isDelim = (c: string) => '()<>[]{}/%'.includes(c);
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;

function skipString(s: string, i: number): number {
  // s[i] === '('
  let depth = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') i++;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i + 1;
  }
  return s.length;
}

function skipComposite(s: string, i: number): number {
  // s[i] is '[' or '<<'; returns index just past the matching close.
  let depth = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '(') i = skipString(s, i);
    else if (c === '%') while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++;
    else if (c === '[') (depth++, i++);
    else if (c === ']') {
      i++;
      if (--depth <= 0) return i;
    } else if (c === '<' && s[i + 1] === '<') (depth++, (i += 2));
    else if (c === '>' && s[i + 1] === '>') {
      i += 2;
      if (--depth <= 0) return i;
    } else i++;
  }
  return s.length;
}

export interface RawOp {
  word: string; // the operator, e.g. "Tj", "Do", "BI"
  start: number; // start of the operator keyword (for "BI": the whole inline image up to "EI")
  end: number; // just past the operator (for "BI": just past "EI")
  operands: { start: number; text: string }[];
}

// Splits a content stream into its operators, each with the operands before it.
export function scanOps(src: string): RawOp[] {
  const out: RawOp[] = [];
  let operands: { start: number; text: string }[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (isWs(c)) {
      i++;
    } else if (c === '%') {
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
    } else if (c === '(') {
      const e = skipString(src, i);
      operands.push({ start: i, text: src.slice(i, e) });
      i = e;
    } else if (c === '[' || (c === '<' && src[i + 1] === '<')) {
      const e = skipComposite(src, i);
      operands.push({ start: i, text: src.slice(i, e) });
      i = e;
    } else if (c === '<') {
      const e = src.indexOf('>', i);
      const end = e < 0 ? n : e + 1;
      operands.push({ start: i, text: src.slice(i, end) });
      i = end;
    } else if (c === '/') {
      const s = i++;
      while (i < n && !isWs(src[i]) && !isDelim(src[i])) i++;
      operands.push({ start: s, text: src.slice(s, i) });
    } else if (isDelim(c)) {
      i++; // stray ')', ']', '>', '{', '}'
    } else {
      const s = i;
      while (i < n && !isWs(src[i]) && !isDelim(src[i])) i++;
      const word = src.slice(s, i);
      if (NUMBER.test(word)) {
        operands.push({ start: s, text: word });
        continue;
      }
      if (word === 'BI') {
        // Inline image: skip the binary data up to "EI".
        const id = /[\s]ID[\s]/g;
        id.lastIndex = i;
        const m = id.exec(src);
        if (m) {
          const ei = /[\s]EI(?=[\s]|$)/g;
          ei.lastIndex = m.index + m[0].length;
          const e = ei.exec(src);
          i = e ? e.index + e[0].length : n;
        }
      }
      out.push({ word, start: s, end: i, operands });
      operands = [];
    }
  }
  return out;
}

export function findShowOps(src: string): ShowToken[] {
  const out: ShowToken[] = [];
  for (const op of scanOps(src)) {
    const w = op.word;
    if (w !== 'Tj' && w !== 'TJ' && w !== "'" && w !== '"') continue;
    const need = w === '"' ? 3 : 1;
    if (op.operands.length < need) continue;
    const used = op.operands.slice(op.operands.length - need);
    out.push({ kind: w, start: used[0].start, end: op.end, operands: used.map((o) => o.text) });
  }
  return out;
}

export interface ImageToken {
  kind: 'Do' | 'BI';
  start: number; // first operand (Do) or the "BI" keyword
  end: number;
  name: string | null; // "/Im0" for Do
}

// Every operator that paints an XObject (image or form) or an inline image, in order.
export function findImageOps(src: string): ImageToken[] {
  const out: ImageToken[] = [];
  for (const op of scanOps(src)) {
    if (op.word === 'BI') out.push({ kind: 'BI', start: op.start, end: op.end, name: null });
    else if (op.word === 'Do' && op.operands.length) {
      const name = op.operands[op.operands.length - 1];
      out.push({ kind: 'Do', start: name.start, end: op.end, name: name.text });
    }
  }
  return out;
}

// Replaces the given ranges of `src`. Ranges must not overlap.
export function replaceRanges(src: string, ranges: { start: number; end: number; text: string }[]): string {
  let out = '';
  let pos = 0;
  for (const r of [...ranges].sort((x, y) => x.start - y.start)) {
    out += src.slice(pos, r.start) + r.text;
    pos = r.end;
  }
  return out + src.slice(pos);
}

const fmt = (n: number) => String(+n.toFixed(3));

// Replaces the chosen show operators with a pure position shift of the same
// width. `advances` maps the index within `tokens` to the advance (1/1000 units).
export function blankShowOps(src: string, tokens: ShowToken[], advances: Map<number, number>): string {
  let out = '';
  let pos = 0;
  tokens.forEach((t, idx) => {
    const adv = advances.get(idx);
    if (adv === undefined) return;
    const shift = `[${fmt(-adv)}] TJ`;
    let replacement = shift;
    if (t.kind === "'") replacement = `T* ${shift}`;
    else if (t.kind === '"') replacement = `${t.operands[0]} Tw ${t.operands[1]} Tc T* ${shift}`;
    out += src.slice(pos, t.start) + replacement;
    pos = t.end;
  });
  return out + src.slice(pos);
}
