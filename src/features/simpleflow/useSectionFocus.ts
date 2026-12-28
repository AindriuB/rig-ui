import { useEffect, useRef, type FocusEvent } from 'react';

/**
 * When a new answer removes the focused element inside the box that takes `box`, moves focus to
 * `target`. Call it after any effect that moves focus itself.
 */
export function useSectionFocus<T extends HTMLElement>() {
  const target = useRef<T>(null);
  // What has focus inside the box; a blur means the reader moved, removal sends none.
  const focused = useRef<Element | null>(null);
  useEffect(() => {
    if (focused.current?.isConnected !== false) return;
    focused.current = null;
    target.current?.focus({ preventScroll: true });
  });
  const box = {
    onFocus: (e: FocusEvent) => void (focused.current = e.target),
    onBlur: () => void (focused.current = null),
  };
  return { target, box };
}
