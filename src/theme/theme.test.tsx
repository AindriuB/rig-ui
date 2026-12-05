/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { act, renderHook } from '@testing-library/react';
import bootSrc from '../../public/theme-boot.js?raw';
import {
  developerColour,
  DEVELOPER_PALETTE,
  initials,
  stateColour,
  usePrefersReducedMotion,
  useTheme,
} from '.';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('useTheme', () => {
  it('defaults to dark and sets data-theme', () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  it('setTheme persists to localStorage and updates the attribute', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('light'));
    expect(result.current.theme).toBe('light');
    expect(localStorage.getItem('rig-ui.theme')).toBe('light');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });

  it('toggle flips between dark and light', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.toggle());
    expect(result.current.theme).toBe('light');
    act(() => result.current.toggle());
    expect(result.current.theme).toBe('dark');
  });

  it('reads a stored light choice and ignores junk', () => {
    localStorage.setItem('rig-ui.theme', 'light');
    expect(renderHook(() => useTheme()).result.current.theme).toBe('light');
    localStorage.setItem('rig-ui.theme', 'purple');
    expect(renderHook(() => useTheme()).result.current.theme).toBe('dark');
  });
});

describe('theme-boot.js', () => {
  const run = () => new Function(bootSrc)();

  it('sets dark by default and light when stored', () => {
    run();
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    localStorage.setItem('rig-ui.theme', 'light');
    run();
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });
});

describe('usePrefersReducedMotion', () => {
  it('reflects the media query and updates on change', () => {
    const original = window.matchMedia;
    let matches = false;
    const fns = new Set<() => void>();
    window.matchMedia = ((q: string) => ({
      get matches() {
        return matches;
      },
      media: q,
      addEventListener: (_: string, f: () => void) => fns.add(f),
      removeEventListener: (_: string, f: () => void) => fns.delete(f),
    })) as unknown as typeof window.matchMedia;
    try {
      const { result } = renderHook(() => usePrefersReducedMotion());
      expect(result.current).toBe(false);
      act(() => {
        matches = true;
        fns.forEach((f) => f());
      });
      expect(result.current).toBe(true);
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('palettes', () => {
  it('stateColour returns spec colours per theme', () => {
    expect(stateColour('planned', 'dark')).toBe('#a4abb6');
    expect(stateColour('implementing', 'dark')).toBe('#f5a623');
    expect(stateColour('reviewed', 'dark')).toBe('#a394ff');
    expect(stateColour('verified', 'light')).toBe('#1f7f93');
    expect(stateColour('merged', 'light')).toBe('#177a4c');
  });

  it('stateColour falls back deterministically for unknown states', () => {
    const a = stateColour('blocked', 'dark');
    expect(stateColour('blocked', 'dark')).toBe(a);
    expect(stateColour('toString', 'dark')).toMatch(/^#/);
  });

  it('developerColour is stable and drawn from a palette of 8 or more', () => {
    expect(DEVELOPER_PALETTE.length).toBeGreaterThanOrEqual(8);
    expect(developerColour('a@b.c')).toBe(developerColour('a@b.c'));
    const seen = new Set(Array.from({ length: 200 }, (_, i) => developerColour(`dev-${i}`)));
    expect(seen.size).toBeGreaterThan(4);
    for (const c of seen) expect(DEVELOPER_PALETTE).toContain(c);
  });

  it('initials gives 1-2 upper-case characters', () => {
    expect(initials('ann lee')).toBe('AL');
    expect(initials('bo')).toBe('BO');
    expect(initials('x')).toBe('X');
    expect(initials('')).toBe('?');
    expect(initials('  ')).toMatch(/^[A-Z?]{1,2}$/);
    expect(initials('cy.dee.fox@example.com')).toBe('CD');
  });
});

describe('useTheme with blocked storage', () => {
  it('keeps the chosen theme in memory when setItem throws', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('light'));
    expect(result.current.theme).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    act(() => result.current.toggle());
    expect(result.current.theme).toBe('dark');
    spy.mockRestore();
    act(() => result.current.setTheme('dark')); // clears the in-memory fallback
  });
});

describe('app.css --rig-* overrides', () => {
  // Vitest empties CSS imports, so read the files.
  const appCss = readFileSync('src/theme/app.css', 'utf8');
  const tokensCss = readFileSync('src/theme/tokens.css', 'utf8');
  const decls = (css: string, open: string) => {
    const start = css.indexOf(open);
    const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
    return Object.fromEntries(
      [...body.matchAll(/(--rig-(?!font)[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]),
    );
  };
  const dark = decls(tokensCss, ':root,');
  const light = decls(tokensCss, '[data-md-color-scheme="default"]');

  it('sets the dark tokens.css values under html[data-theme=dark]', () => {
    expect(Object.keys(dark).length).toBeGreaterThan(8);
    expect(decls(appCss, "html[data-theme='dark']:root")).toMatchObject(dark);
  });

  it('sets the light tokens.css values under html[data-theme=light]', () => {
    expect(Object.keys(light).length).toBeGreaterThan(8);
    expect(decls(appCss, "html[data-theme='light']:root")).toMatchObject(light);
  });
});
