export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function formatAgo(iso: string, now: Date): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return `${formatDuration((now.getTime() - t) / 1000)} ago`;
}

export function parseExternal(
  ref: string | null | undefined,
): { tracker: string; key: string } | null {
  if (!ref) return null;
  const i = ref.indexOf(':');
  if (i <= 0 || i === ref.length - 1) return null;
  return { tracker: ref.slice(0, i), key: ref.slice(i + 1) };
}

export interface CsvColumn {
  key: string;
  header?: string;
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'string' ? v : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180: CRLF line breaks, no trailing break. */
export function toCsv(
  rows: readonly Record<string, unknown>[],
  columns: readonly CsvColumn[],
): string {
  const lines = [columns.map((c) => cell(c.header ?? c.key)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => cell(r[c.key])).join(','));
  return lines.join('\r\n');
}
