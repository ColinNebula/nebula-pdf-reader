import type { Annotation, Rect } from '../types';

export function bounds(a: Annotation): Rect {
  switch (a.type) {
    case 'line':
    case 'arrow':
      return {
        x: Math.min(a.x1, a.x2),
        y: Math.min(a.y1, a.y2),
        w: Math.abs(a.x2 - a.x1),
        h: Math.abs(a.y2 - a.y1),
      };
    case 'draw': {
      const xs = a.points.map((p) => p[0]);
      const ys = a.points.map((p) => p[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
    default:
      return { x: a.x, y: a.y, w: a.w, h: a.h };
  }
}

// Move/scale an annotation so that its bounding box becomes `r`.
export function withBounds(a: Annotation, r: Rect): Annotation {
  const b = bounds(a);
  const mx = (v: number) => (b.w ? r.x + ((v - b.x) * r.w) / b.w : r.x);
  const my = (v: number) => (b.h ? r.y + ((v - b.y) * r.h) / b.h : r.y);
  switch (a.type) {
    case 'line':
    case 'arrow':
      return { ...a, x1: mx(a.x1), y1: my(a.y1), x2: mx(a.x2), y2: my(a.y2) };
    case 'draw':
      return { ...a, points: a.points.map(([x, y]) => [mx(x), my(y)] as [number, number]) };
    case 'textedit':
      return { ...a, x: r.x, y: r.y, w: r.w, h: r.h, ox: a.ox + (r.x - a.x), oy: a.oy + (r.y - a.y) };
    default:
      return { ...a, x: r.x, y: r.y, w: r.w, h: r.h };
  }
}

export function normRect(x1: number, y1: number, x2: number, y2: number): Rect {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

export const newId = () => Math.random().toString(36).slice(2, 10);
