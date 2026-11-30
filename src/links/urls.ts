import type { LinkConfig, PrRef } from './types';

function safe(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

export function splitExternal(
  external: string | null | undefined,
): { tracker: string; key: string } | null {
  if (!external) return null;
  const i = external.indexOf(':');
  if (i <= 0 || i === external.length - 1) return null;
  return { tracker: external.slice(0, i), key: external.slice(i + 1) };
}

export function trackerUrl(
  external: string | null | undefined,
  config: Pick<LinkConfig, 'trackers'>,
): string | null {
  const parts = splitExternal(external);
  if (!parts) return null;
  const template = Object.hasOwn(config.trackers, parts.tracker)
    ? config.trackers[parts.tracker]
    : undefined;
  if (!template) return null;
  return safe(template.replaceAll('{key}', encodeURIComponent(parts.key)));
}

function isUrl(s: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(s);
}

export function prNumber(pr: PrRef): string | null {
  if (pr == null) return null;
  if (typeof pr === 'object') return pr.number == null ? null : prNumber(pr.number);
  const s = String(pr).trim();
  return /^\d+$/.test(s) ? s : null;
}

export function prUrl(
  repo: string | null | undefined,
  pr: PrRef,
  config: Pick<LinkConfig, 'prs'>,
): string | null {
  if (pr == null) return null;
  const direct = typeof pr === 'object' ? pr.url : typeof pr === 'string' ? pr.trim() : undefined;
  if (direct && isUrl(direct)) return safe(direct);
  const number = prNumber(pr);
  if (number === null) return null;
  const { byRepo, default: fallback } = config.prs;
  const template = (repo && Object.hasOwn(byRepo, repo) ? byRepo[repo] : undefined) ?? fallback;
  if (!template) return null;
  return safe(template.replaceAll('{number}', number));
}
