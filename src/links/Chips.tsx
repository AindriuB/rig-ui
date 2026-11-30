import { prNumber, prUrl, splitExternal, trackerUrl } from './urls';
import { useLinkConfig } from './useLinkConfig';
import type { PrRef } from './types';

function Chip({ href, label, kind }: { href: string | null; label: string; kind: string }) {
  if (href === null) {
    return (
      <span className="ui-chip" data-link={kind}>
        {label}
      </span>
    );
  }
  return (
    <a className="ui-chip" data-link={kind} href={href} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}

export function TrackerChip({ external }: { external: string | null | undefined }) {
  const config = useLinkConfig();
  const parts = splitExternal(external);
  if (!parts) return null;
  return <Chip kind="tracker" href={trackerUrl(external, config)} label={parts.key} />;
}

export function PrChip({ repo, pr }: { repo?: string | null; pr: PrRef }) {
  const config = useLinkConfig();
  if (pr == null) return null;
  const number = prNumber(pr);
  const url = typeof pr === 'object' ? pr.url : pr;
  const label =
    number !== null
      ? `#${number}`
      : String(typeof url === 'string' ? url.replace(/\/+$/, '').split('/').pop() : 'PR');
  return <Chip kind="pr" href={prUrl(repo, pr, config)} label={label} />;
}
