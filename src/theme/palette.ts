import type { Theme } from './theme';

const STATES: Record<string, Record<Theme, string>> = {
  planned: { dark: '#a4abb6', light: '#4a515b' },
  implementing: { dark: '#f5a623', light: '#8f5800' },
  reviewed: { dark: '#a394ff', light: '#5b49c9' },
  verified: { dark: '#6cc5d9', light: '#1f7f93' },
  merged: { dark: '#3ecf8e', light: '#177a4c' },
};

const FALLBACK: Record<Theme, string[]> = {
  dark: ['#a4abb6', '#c3b5a0', '#9fb3c8'],
  light: ['#4a515b', '#6b5a3c', '#3d5a78'],
};

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Colour for a workflow state; unknown states hash to a fixed muted colour. */
export function stateColour(state: string, theme: Theme): string {
  const known = Object.hasOwn(STATES, state) ? STATES[state] : undefined;
  if (known) return known[theme];
  const set = FALLBACK[theme];
  return set[hash(state) % set.length]!;
}

/** Mid-tone fills that read on both themes; pair with DEVELOPER_INK text. */
export const DEVELOPER_PALETTE = [
  '#e8a0bf',
  '#9ecbff',
  '#d6c78a',
  '#b5e08c',
  '#f2a67c',
  '#b9a6f0',
  '#7fd6c2',
  '#e6b3e6',
] as const;

export const DEVELOPER_INK = '#15171b';

export function developerColour(subject: string): string {
  return DEVELOPER_PALETTE[hash(subject) % DEVELOPER_PALETTE.length]!;
}

/** One or two upper-case characters taken from the subject. */
export function initials(subject: string): string {
  const base = subject.includes('@') ? subject.split('@')[0]! : subject;
  const parts = base.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (parts.length === 0) return '?';
  const chars =
    parts.length === 1
      ? Array.from(parts[0]!).slice(0, 2)
      : [Array.from(parts[0]!)[0]!, Array.from(parts[1]!)[0]!];
  return chars.join('').toUpperCase().slice(0, 2);
}
