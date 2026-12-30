import { describe, expect, it } from 'vitest';
import { formatAmount, formatCost } from './money';

describe('formatAmount', () => {
  it.each([
    [2769572, '$2.77'],
    [400000, '$0.40'],
    [2000000, '$2.00'],
    [1234500000, '$1,234.50'],
    [4000, 'under $0.01'],
    [0, '$0.00'],
  ])('writes %i millionths as %s', (millionths, text) => {
    expect(formatAmount(millionths)).toBe(text);
  });
});

describe('formatCost', () => {
  it('writes a range with both ends', () => {
    expect(formatCost({ low: 400000, high: 2000000 })).toBe('$0.40 to $2.00');
  });
  it('writes one amount when both ends read the same', () => {
    expect(formatCost({ low: 2769572, high: 2770001 })).toBe('$2.77');
  });
});
