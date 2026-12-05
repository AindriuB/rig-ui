import { describe, expect, it } from 'vitest';
import { canZoomIn, canZoomOut, resolveZoom, zoomReducer, type ZoomState } from './zoom';

const base = { rowPitch: 44, barHeight: 28, scale: 0.8 };
const auto: ZoomState = { mode: 'auto' };

describe('zoom reducer', () => {
  it('steps from auto, freezing the fitted geometry', () => {
    const s = zoomReducer(auto, { type: 'set', scale: 0.8 * 1.25, base });
    expect(s).toEqual({ mode: 'manual', rowPitch: 44, barHeight: 28, scale: 1 });
  });

  it('keeps manual geometry on later steps and clamps to [0.5, 2]', () => {
    const m = zoomReducer(auto, { type: 'set', scale: 1, base });
    const other = { rowPitch: 60, barHeight: 34, scale: 1 };
    expect(zoomReducer(m, { type: 'set', scale: 9, base: other })).toMatchObject({
      rowPitch: 44,
      scale: 2,
    });
    expect(zoomReducer(m, { type: 'set', scale: 0.1, base: other })).toMatchObject({ scale: 0.5 });
  });

  it('Fit returns to auto, and a resize re-fits only in auto', () => {
    const m = zoomReducer(auto, { type: 'set', scale: 1.5, base });
    expect(zoomReducer(m, { type: 'fit' })).toEqual(auto);
    const resized = { rowPitch: 38, barHeight: 24, scale: 0.75 };
    expect(resolveZoom(auto, resized)).toEqual(resized);
    expect(resolveZoom(m, resized)).toEqual({ rowPitch: 44, barHeight: 28, scale: 1.5 });
  });

  it('knows the limits', () => {
    expect(canZoomIn(2)).toBe(false);
    expect(canZoomIn(1.99)).toBe(true);
    expect(canZoomOut(0.5)).toBe(false);
    expect(canZoomOut(0.51)).toBe(true);
  });
});
