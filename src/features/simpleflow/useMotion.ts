import { useState } from 'react';
import { usePrefersReducedMotion } from '../../theme/theme';

/** The reader's Pause, and whether anything may move. Not remembered after the page closes. */
export function useMotion() {
  const reduced = usePrefersReducedMotion();
  const [paused, setPaused] = useState(false);
  return { paused, setPaused, still: paused || reduced };
}
