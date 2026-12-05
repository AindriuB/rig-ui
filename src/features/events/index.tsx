import { useMemo } from 'react';
import type { FeedItem } from '../../api/types';
import { useStore, type EventsTab } from '../../state';
import { usePrefersReducedMotion } from '../../theme';
import { SignalDots } from '../../ui';
import { AuditForm } from './AuditForm';
import { EventRow } from './EventRow';
import { displayKind, matchesStoreFilters, type AuditQuery } from './model';
import { useAudit } from './useAudit';
import './events.css';

export { displayKind, describe } from './model';

const TABS: { id: EventsTab; label: string }[] = [
  { id: 'events', label: 'Events' },
  { id: 'audit', label: 'Audit' },
  { id: 'findings', label: 'Findings' },
];

/** `YYYY-MM-DDTHH:mm` for a datetime-local input, or ''. */
const localInput = (iso: string | undefined): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const time = (i: FeedItem) => Date.parse(i.event.time) || 0;

export function EventsPanel() {
  const tab = useStore((s) => s.eventsTab);
  const setTab = useStore((s) => s.setEventsTab);
  const stored = useStore((s) => s.events);
  const filters = useStore((s) => s.filters);
  const teams = useStore((s) => s.teams);
  const reduced = usePrefersReducedMotion();
  const audit = useAudit();

  const liveRows = useMemo(
    () =>
      stored
        .filter((e) => matchesStoreFilters(e.item, filters, teams))
        .map((e) => ({ key: e.cursor, item: e.item })),
    [stored, filters, teams],
  );
  const live = useMemo(() => liveRows.map((r) => r.item), [liveRows]);
  const findings = useMemo(() => {
    const seen = new Set<string>();
    const out: FeedItem[] = [];
    for (const i of [...live, ...audit.items]) {
      if (displayKind(i) !== 'finding' || seen.has(i.event.id)) continue;
      seen.add(i.event.id);
      out.push(i);
    }
    return out.sort((a, b) => time(b) - time(a));
  }, [live, audit.items]);

  const rows = tab === 'events' ? live : tab === 'audit' ? audit.items : findings;
  // Keys must not depend on list position: new live events would remount every row.
  const keyed = useMemo(() => {
    if (tab === 'events') return liveRows;
    const seen = new Map<string, number>();
    return rows.map((item) => {
      const n = seen.get(item.event.id) ?? 0;
      seen.set(item.event.id, n + 1);
      return { key: n ? `${item.event.id}:${n}` : item.event.id, item };
    });
  }, [tab, liveRows, rows]);
  const noun = tab === 'findings' ? 'findings' : tab === 'audit' ? 'results' : 'events';
  const initial: AuditQuery = {
    developer: filters.developers[0] ?? '',
    repo: filters.repos[0] ?? '',
    from: localInput(filters.from),
    to: localInput(filters.to),
  };

  return (
    <div className="ev-pane" data-testid="panel-events">
      <div className="ev-tabs" role="tablist">
        <SignalDots />
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
        <span className="ev-count mono">
          {rows.length} {noun}
        </span>
      </div>
      <div className="ev-body">
        {tab === 'events' && (
          <div className="ev-prompt mono">
            $ rig-hq events --follow{' '}
            <span className="ev-cursor" data-animated={!reduced} aria-hidden="true">
              █
            </span>
          </div>
        )}
        {tab === 'audit' && (
          <>
            <AuditForm initial={initial} busy={audit.loading} onSearch={audit.search} />
            {audit.error && <p role="alert">{audit.error}</p>}
            {audit.loading && <p role="status">Loading…</p>}
          </>
        )}
        <ul className="ev-list" aria-live="polite">
          {keyed.map((r) => (
            <EventRow key={r.key} item={r.item} live={tab === 'events'} />
          ))}
        </ul>
        {tab === 'audit' && audit.more !== null && !audit.loading && (
          <button type="button" className="ev-more" onClick={audit.loadMore}>
            Load more
          </button>
        )}
        {tab === 'audit' &&
          audit.searched &&
          !audit.loading &&
          !audit.error &&
          rows.length === 0 && <p className="ev-empty">No matching events.</p>}
      </div>
    </div>
  );
}
