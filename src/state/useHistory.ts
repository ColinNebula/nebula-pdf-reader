import { useCallback, useState } from 'react';
import type { AnnotationMap } from '../types';

export interface Snapshot {
  bytes: Uint8Array;
  annotations: AnnotationMap;
}

interface History {
  past: Snapshot[];
  present: Snapshot | null;
  future: Snapshot[];
  // Set while a continuous edit (drag, typing) is in progress; becomes one undo step.
  liveBase: Snapshot | null;
}

const EMPTY: History = { past: [], present: null, future: [], liveBase: null };

export function useHistory() {
  const [h, setH] = useState<History>(EMPTY);

  const reset = useCallback((s: Snapshot) => setH({ past: [], present: s, future: [], liveBase: null }), []);

  const commit = useCallback(
    (s: Snapshot) =>
      setH((p) => ({
        past: p.present ? [...p.past, p.liveBase ?? p.present] : p.past,
        present: s,
        future: [],
        liveBase: null,
      })),
    [],
  );

  // Update annotations without creating an undo step per call.
  const setLive = useCallback(
    (fn: (m: AnnotationMap) => AnnotationMap) =>
      setH((p) =>
        p.present
          ? {
              ...p,
              liveBase: p.liveBase ?? p.present,
              present: { ...p.present, annotations: fn(p.present.annotations) },
            }
          : p,
      ),
    [],
  );

  const endLive = useCallback(
    () =>
      setH((p) =>
        p.liveBase ? { ...p, past: [...p.past, p.liveBase], future: [], liveBase: null } : p,
      ),
    [],
  );

  const undo = useCallback(
    () =>
      setH((p) => {
        if (!p.present) return p;
        // Undoing mid-edit just discards the in-progress edit.
        if (p.liveBase) return { ...p, present: p.liveBase, liveBase: null };
        if (!p.past.length) return p;
        return {
          past: p.past.slice(0, -1),
          present: p.past[p.past.length - 1],
          future: [p.present, ...p.future],
          liveBase: null,
        };
      }),
    [],
  );

  const redo = useCallback(
    () =>
      setH((p) => {
        if (!p.present || !p.future.length) return p;
        return {
          past: [...p.past, p.present],
          present: p.future[0],
          future: p.future.slice(1),
          liveBase: null,
        };
      }),
    [],
  );

  return {
    present: h.present,
    canUndo: h.past.length > 0 || h.liveBase !== null,
    canRedo: h.future.length > 0,
    reset,
    commit,
    setLive,
    endLive,
    undo,
    redo,
  };
}
