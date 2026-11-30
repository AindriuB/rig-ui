import { defaultLinkConfig } from './defaults';
import type { LinkConfig } from './types';

let pending: Promise<LinkConfig> | null = null;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseLinkConfig(raw: unknown): LinkConfig | null {
  if (
    !isRecord(raw) ||
    !isRecord(raw.trackers) ||
    !isRecord(raw.prs) ||
    !isRecord(raw.prs.byRepo)
  ) {
    return null;
  }
  const strings = (r: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'string')) as Record<
      string,
      string
    >;
  const prs: LinkConfig['prs'] = { byRepo: strings(raw.prs.byRepo) };
  if (typeof raw.prs.default === 'string') prs.default = raw.prs.default;
  return { trackers: strings(raw.trackers), prs };
}

export function loadLinkConfig(): Promise<LinkConfig> {
  pending ??= (async () => {
    try {
      const res = await fetch('/rig-ui.config.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cfg = parseLinkConfig(await res.json());
      if (!cfg) throw new Error('invalid shape');
      return cfg;
    } catch (e) {
      console.warn(`rig-ui: link config unavailable, using defaults (${String(e)})`);
      return defaultLinkConfig;
    }
  })();
  return pending;
}

export function resetLinkConfigCache(): void {
  pending = null;
}
