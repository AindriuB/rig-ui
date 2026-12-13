import { openMap } from './support/open-map';
import type { Page } from '@playwright/test';
import { expect, test } from './support/test';

const TOKENS = {
  dark: {
    '--rig-bg': '#15171b',
    '--rig-surface': '#1e2127',
    '--rig-text': '#e8eaed',
    '--rig-text-muted': '#a4abb6',
    '--rig-border': '#667080',
    '--rig-accent': '#f5a623',
  },
  light: {
    '--rig-bg': '#f7f6f3',
    '--rig-surface': '#ffffff',
    '--rig-text': '#1b1e23',
    '--rig-text-muted': '#4a515b',
    '--rig-border': '#858b95',
    '--rig-accent': '#8f5800',
  },
} as const;
type Mode = 'dark' | 'light';
const COMBOS: Array<[Mode, Mode]> = [
  ['dark', 'dark'],
  ['dark', 'light'],
  ['light', 'dark'],
  ['light', 'light'],
];

async function setApp(page: Page, want: Mode) {
  const html = page.locator('html');
  if ((await html.getAttribute('data-theme')) === want) return;
  await page.getByRole('button', { name: /switch to (light|dark) theme/i }).click();
  await expect(html).toHaveAttribute('data-theme', want);
}

const tokens = (page: Page) =>
  page.evaluate<Record<string, string>>(`(() => {
    const probe = document.createElement('div');
    document.body.append(probe);
    const out = {};
    for (const n of ${JSON.stringify(Object.keys(TOKENS.dark))}) {
      probe.style.color = 'var(' + n + ')';
      out[n] = getComputedStyle(probe).color;
    }
    probe.remove();
    return out;
  })()`);

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

for (const [app, os] of COMBOS) {
  test(`AC1 AC4 app ${app} with OS ${os}: tokens follow the app and Save current view shows`, async ({
    signedIn: page,
  }) => {
    await page.emulateMedia({ colorScheme: os });
    await setApp(page, app);
    const got = await tokens(page);
    for (const [name, hex] of Object.entries(TOKENS[app])) expect(got[name]).toBe(rgb(hex));
    const btn = page.getByRole('button', { name: 'Save current view' });
    await expect(btn).toBeVisible();
    const c = await page.evaluate<{ color: string; bg: string }>(`(() => {
      const el = document.evaluate('//button[normalize-space()="Save current view"]', document, null, 9).singleNodeValue;
      let bg = '';
      for (let n = el; n; n = n.parentElement) {
        const b = getComputedStyle(n).backgroundColor;
        if (b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') { bg = b; break; }
      }
      return { color: getComputedStyle(el).color, bg };
    })()`);
    expect(c.color).not.toBe(c.bg);
  });
}

test('AC2 app dark with OS light: canvas and developer names use the dark theme', async ({
  signedIn: page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await setApp(page, 'dark');
  await openMap(page);
  const canvas = page.getByTestId('flow-canvas').first();
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveCSS('background-color', rgb('#15171b'));
  const name = page
    .getByTestId('panel-explorer')
    .locator('button:has(.explorer-label:text-is("cyd")) .explorer-label');
  await expect(name).toHaveCSS('color', rgb('#e8eaed'));
});

test('AC3 dockview theme class follows the toggle and keeps the panels', async ({
  signedIn: page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await setApp(page, 'dark');
  const dock = page.getByTestId('dock').locator('.dv-shell');
  await expect(dock).toHaveClass(/dockview-theme-dark/);
  const tabs = await page.getByRole('tab').count();
  await setApp(page, 'light');
  await expect(dock).toHaveClass(/dockview-theme-light/);
  await expect(dock).not.toHaveClass(/dockview-theme-dark/);
  await expect(page.getByRole('tab')).toHaveCount(tabs);
  await setApp(page, 'dark');
  await expect(dock).toHaveClass(/dockview-theme-dark/);
});
