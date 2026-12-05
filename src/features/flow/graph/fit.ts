import { BH, HEAD, ROW } from '../bus';

/**
 * Smallest row pitch compaction goes to. Two-way spine labels (a count each
 * way) stack in the gap between two bars, about 26px of text, so the gap at
 * this pitch with `MIN_BAR` bars has to hold them without touching a bar.
 */
export const MIN_PITCH = 54;
/** Bar height at `MIN_PITCH`; it grows linearly to `BH` at `ROW`. */
export const MIN_BAR = 24;
/** Below this the graph stops shrinking and the canvas scrolls. */
export const MIN_SCALE = 0.75;

export interface FitInput {
  /** Room for the graph: the canvas less padding. 0 means not measured yet. */
  width: number;
  /** Room for the graph: the canvas less padding and the legend. */
  height: number;
  rows: number;
  /** The layout's natural width (it does not depend on the pitch). */
  layoutWidth: number;
}

export interface Fit {
  rowPitch: number;
  barHeight: number;
  scale: number;
}

const barFor = (pitch: number) =>
  Math.round(MIN_BAR + ((BH - MIN_BAR) * (pitch - MIN_PITCH)) / (ROW - MIN_PITCH));

/** The layout's height for `rows` rows, as `busLayout` computes it. */
export const layoutHeight = (rows: number, pitch: number, bar: number) =>
  HEAD + rows * pitch - (pitch - bar) + 10;

/** Compact row pitch and bar height first, then scale down; never above 1. */
export function fit({ width, height, rows, layoutWidth }: FitInput): Fit {
  const natural: Fit = { rowPitch: ROW, barHeight: BH, scale: 1 };
  if (width <= 0 || height <= 0) return natural;
  // Width never compacts: only scale answers it.
  const s0 = Math.max(MIN_SCALE, Math.min(1, width / layoutWidth));
  const room = height / s0;
  for (let p = ROW; p >= MIN_PITCH; p--) {
    if (layoutHeight(rows, p, barFor(p)) <= room) {
      return { rowPitch: p, barHeight: barFor(p), scale: s0 };
    }
  }
  const need = layoutHeight(rows, MIN_PITCH, MIN_BAR);
  const scale = Math.max(MIN_SCALE, Math.min(s0, height / need));
  return { rowPitch: MIN_PITCH, barHeight: MIN_BAR, scale };
}
