function compact(v: unknown): string {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function DetailItem({ item, field }: { item: unknown; field: 'summary' | 'text' }) {
  const text = isRecord(item) ? item[field] : undefined;
  if (!isRecord(item) || typeof text !== 'string') {
    return <li className="insp-item">{compact(item)}</li>;
  }
  const meta = (['severity', 'status', 'path', 'sha'] as const)
    .map((k) => item[k])
    .filter((v): v is string => typeof v === 'string' && v !== '');
  return (
    <li className="insp-item">
      <span>{text}</span>
      {meta.length > 0 && <span className="insp-meta"> {meta.join(' · ')}</span>}
    </li>
  );
}
