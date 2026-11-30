import { useEffect, useSyncExternalStore } from 'react';

export type Theme = 'dark' | 'light';

export const THEME_KEY = 'rig-ui.theme';

const listeners = new Set<() => void>();

// Set when storage cannot be written, so read() still follows the choice.
let memory: Theme | null = null;

function read(): Theme {
  if (memory) return memory;
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function apply(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme);
}

function write(theme: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
    memory = null;
  } catch {
    // Storage unavailable: keep the choice in memory for this page only.
    memory = theme;
  }
  apply(theme);
  listeners.forEach((fn) => fn());
}

export function useTheme(): {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggle: () => void;
} {
  const theme = useSyncExternalStore(subscribe, read, () => 'dark' as Theme);
  useEffect(() => {
    apply(theme);
  }, [theme]);
  return {
    theme,
    setTheme: write,
    toggle: () => write(read() === 'dark' ? 'light' : 'dark'),
  };
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (fn) => {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      mq.addEventListener('change', fn);
      return () => mq.removeEventListener('change', fn);
    },
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => false,
  );
}
