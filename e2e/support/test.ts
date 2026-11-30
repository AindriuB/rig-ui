// Playwright fixtures must destructure their first argument, even when empty.
/* eslint-disable no-empty-pattern */
// The only import a spec needs: `test`, `expect`, and the helpers below.
import { test as base, expect, type Page } from '@playwright/test';
import { feedFixture } from '../../src/api/fixtures';
import type { FeedItem } from '../../src/api/types';
import type { RecordedRequest } from './mock-righq';

export * from '../../src/api/fixtures';
export { expect };
export type { FeedItem, RecordedRequest };

const hqUrl = () => {
  const url = process.env.E2E_HQ_URL;
  if (!url) throw new Error('E2E_HQ_URL is not set; run through `playwright test`');
  return url;
};

async function control<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${hqUrl()}/__control/${path}`, init);
  if (!res.ok) throw new Error(`mock rig-hq control ${path} answered ${res.status}`);
  return (await res.json()) as T;
}

/** A feed item that is valid for the stream, unique per call. */
let emitted = 0;
export function sampleFeedItem(overrides: Partial<FeedItem> = {}): FeedItem {
  emitted++;
  const base = structuredClone(feedFixture[0]!);
  base.event = {
    ...base.event,
    id: `e-emit-${emitted}-${Date.now()}`,
    seq: 10_000 + emitted,
    time: new Date().toISOString(),
  };
  return { ...base, ...overrides };
}

interface Fixtures {
  /** Page that has signed in through the mock issuer and is on `/`. */
  signedIn: Page;
  /** Send one feed item to every open stream; resolves with its cursor. */
  emit: (item: FeedItem) => Promise<string>;
  /** Requests the mock rig-hq has seen since the last reset. */
  requests: () => Promise<RecordedRequest[]>;
  /** Access tokens the mock rig-hq has been sent as bearers. */
  bearerTokens: () => Promise<string[]>;
  guard: void;
  resetMock: void;
}

export const test = base.extend<Fixtures>({
  // globalSetup picks the port, so the URL is read here, not in the config.
  baseURL: async ({}, provide) => {
    await provide(process.env.E2E_BASE_URL);
  },
  resetMock: [
    async ({}, provide) => {
      await control('reset', { method: 'POST' });
      await provide();
    },
    { auto: true },
  ],
  // Fails the test on any page console.error or CSP violation.
  guard: [
    async ({ page }, provide) => {
      const problems: string[] = [];
      await page.addInitScript(`
        document.addEventListener('securitypolicyviolation', (e) => {
          console.error('CSP violation: ' + e.violatedDirective + ' ' + e.blockedURI);
        });
      `);
      page.on('console', (msg) => {
        if (msg.type() === 'error') problems.push(`console.error: ${msg.text()}`);
      });
      await provide();
      expect(problems, 'the page logged errors').toEqual([]);
    },
    { auto: true },
  ],
  signedIn: async ({ page }, provide) => {
    await page.goto('/auth/login?returnTo=/');
    await page.waitForURL((u) => u.pathname === '/');
    await provide(page);
  },
  emit: async ({}, provide) => {
    await provide(async (item) => {
      const { cursor } = await control<{ cursor: string }>('emit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(item),
      });
      return cursor;
    });
  },
  requests: async ({}, provide) => {
    await provide(() => control<RecordedRequest[]>('requests'));
  },
  bearerTokens: async ({}, provide) => {
    await provide(() => control<string[]>('tokens'));
  },
});
