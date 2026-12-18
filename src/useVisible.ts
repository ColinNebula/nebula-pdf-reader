import { useEffect, useState, type RefObject } from 'react';

// True while the element is within `margin` px of the viewport of its scroll parent.
export function useVisible(ref: RefObject<Element | null>, margin = 800) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), {
      rootMargin: `${margin}px 0px`,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, margin]);
  return visible;
}
