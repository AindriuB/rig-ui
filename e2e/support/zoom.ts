import { chromium, type Page } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from './test';
export async function at400Percent(
  baseURL: string | undefined,
  walkthrough: (page: Page) => Promise<void>,
) {
  const executablePath = process.env.E2E_ZOOM_CHROME;
  test.skip(
    !executablePath,
    'Supply a full Chrome for Testing executable to exercise browser zoom',
  );
  const dir = await mkdtemp(join(tmpdir(), 'rig-zoom-test-'));
  try {
    await mkdir(join(dir, 'Default'));
    await writeFile(
      join(dir, 'Default', 'Preferences'),
      JSON.stringify({ partition: { default_zoom_level: { x: Math.log(4) / Math.log(1.2) } } }),
    );
    const context = await chromium.launchPersistentContext(dir, {
      baseURL,
      executablePath,
      viewport: null,
      headless: true,
      args: ['--window-size=1280,900', '--force-device-scale-factor=1'],
    });
    try {
      const page = context.pages()[0]!;
      await page.goto('/auth/login?returnTo=/');
      await page.waitForURL((u) => u.pathname === '/');
      expect(await page.evaluate(() => [outerWidth, innerWidth, devicePixelRatio])).toEqual([
        1280, 320, 4,
      ]);
      await walkthrough(page);
    } finally {
      await context.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
