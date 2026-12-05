import type { Fit } from './fit';

export const ZOOM_STEP = 1.25;
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;

/** auto follows `fit()`; manual keeps the scale and geometry it had when zoom began. */
export type ZoomState = { mode: 'auto' } | ({ mode: 'manual' } & Fit);

export type ZoomAction =
  | { type: 'fit' }
  /** Zoom to `scale`; from auto, the geometry of `base` (the current fit) is frozen. */
  | { type: 'set'; scale: number; base: Fit };

export const clampScale = (s: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s));

export function zoomReducer(state: ZoomState, action: ZoomAction): ZoomState {
  if (action.type === 'fit') return state.mode === 'auto' ? state : { mode: 'auto' };
  const geometry = state.mode === 'manual' ? state : action.base;
  return {
    mode: 'manual',
    rowPitch: geometry.rowPitch,
    barHeight: geometry.barHeight,
    scale: clampScale(action.scale),
  };
}

/** What to draw: the fit while auto (so a resize re-fits), the kept values while manual. */
export function resolveZoom(state: ZoomState, fitted: Fit): Fit {
  return state.mode === 'auto'
    ? fitted
    : { rowPitch: state.rowPitch, barHeight: state.barHeight, scale: state.scale };
}

export const canZoomIn = (scale: number) => scale < ZOOM_MAX - 1e-9;
export const canZoomOut = (scale: number) => scale > ZOOM_MIN + 1e-9;
