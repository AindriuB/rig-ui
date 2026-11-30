import { describe, expect, it } from 'vitest';
import { formatAgo, formatDuration, parseExternal, toCsv } from './format';

describe('formatDuration', () => {
  it.each([
    [45, '45s'],
    [12 * 60, '12m'],
    [3 * 3600 + 12 * 60, '3h 12m'],
    [2 * 86400 + 4 * 3600, '2d 4h'],
  ])('%s -> %s', (s, out) => expect(formatDuration(s)).toBe(out));
});

describe('formatAgo', () => {
  it('formats against an injected now', () => {
    const now = new Date('2026-11-30T12:00:00Z');
    expect(formatAgo('2026-11-30T11:48:00Z', now)).toBe('12m ago');
    expect(formatAgo('nope', now)).toBe('');
  });
});

describe('parseExternal', () => {
  it('splits tracker and key', () => {
    expect(parseExternal('jira:PROJ-1')).toEqual({ tracker: 'jira', key: 'PROJ-1' });
  });
  it('returns null for malformed input', () => {
    expect(parseExternal('nokey')).toBeNull();
    expect(parseExternal('jira:')).toBeNull();
    expect(parseExternal(null)).toBeNull();
  });
});

describe('toCsv', () => {
  it('quotes commas, quotes and newlines', () => {
    const csv = toCsv([{ a: 'x,"y"\nz', b: 1 }], [{ key: 'a', header: 'A' }, { key: 'b' }]);
    expect(csv).toBe('A,b\r\n"x,""y""\nz",1');
  });
  it('writes empty for missing values', () => {
    expect(toCsv([{ a: null }], [{ key: 'a' }, { key: 'b' }])).toBe('a,b\r\n,');
  });
});
