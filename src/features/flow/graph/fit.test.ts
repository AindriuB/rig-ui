import { describe, expect, it } from 'vitest';
import { BH, HEAD, ROW } from '../bus';
import { fit, layoutHeight, MIN_BAR, MIN_PITCH, MIN_SCALE } from './fit';

const rows = 12;
const layoutWidth = 800;
const naturalH = layoutHeight(rows, ROW, BH);

describe('fit', () => {
  it('uses 60/34/1 before anything is measured', () => {
    expect(fit({ width: 0, height: 0, rows, layoutWidth })).toEqual({
      rowPitch: 60,
      barHeight: 34,
      scale: 1,
    });
  });

  it('keeps the natural layout and never scales above 1 in a larger panel', () => {
    expect(fit({ width: 3000, height: 3000, rows, layoutWidth })).toEqual({
      rowPitch: 60,
      barHeight: 34,
      scale: 1,
    });
  });

  it('compacts pitch and bar at scale 1 when only the height is short', () => {
    const f = fit({ width: 1200, height: naturalH - 60, rows, layoutWidth });
    expect(f.scale).toBe(1);
    expect(f.rowPitch).toBeLessThan(60);
    expect(f.rowPitch).toBeGreaterThanOrEqual(MIN_PITCH);
    expect(f.barHeight).toBeLessThan(34);
    expect(f.barHeight).toBeGreaterThanOrEqual(MIN_BAR);
    expect(layoutHeight(rows, f.rowPitch, f.barHeight)).toBeLessThanOrEqual(naturalH - 60);
  });

  it('scales down once compaction is not enough, to what fits both axes', () => {
    const need = layoutHeight(rows, MIN_PITCH, MIN_BAR);
    const f = fit({ width: 1200, height: need * 0.85, rows, layoutWidth });
    expect(f.rowPitch).toBe(MIN_PITCH);
    expect(f.barHeight).toBe(MIN_BAR);
    expect(f.scale).toBeCloseTo(0.85, 5);
  });

  it('stops at the floor and leaves the rest to scrolling', () => {
    const f = fit({ width: 1200, height: 100, rows, layoutWidth });
    expect(f).toEqual({ rowPitch: MIN_PITCH, barHeight: MIN_BAR, scale: MIN_SCALE });
  });

  it('answers a narrow panel with scale, not compaction', () => {
    const f = fit({ width: 600, height: 3000, rows, layoutWidth });
    expect(f.rowPitch).toBe(60);
    expect(f.barHeight).toBe(34);
    expect(f.scale).toBeCloseTo(0.75, 5);
    const g = fit({ width: 700, height: 3000, rows, layoutWidth });
    expect(g.rowPitch).toBe(60);
    expect(g.scale).toBeCloseTo(0.875, 5);
  });

  it('fits a layout of one row', () => {
    expect(fit({ width: 900, height: HEAD + 100, rows: 1, layoutWidth }).scale).toBe(1);
  });
});
