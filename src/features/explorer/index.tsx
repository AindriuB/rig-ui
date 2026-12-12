import { useState } from 'react';
import { formatAgo, useNow } from '../../lib';
import {
  openCountByRepo,
  openCountByTeam,
  presence,
  useLit,
  useStore,
  wipCount,
} from '../../state';
import type { Focus } from '../../state';
import { Avatar } from '../../ui';
import { SavedViewsSection } from '../reports';
import './explorer.css';

const OTHER = 'Other repos';
const OWN_KINDS = new Set(['developer', 'repo', 'team']);

/** Hover handlers that set the shared focus and clear it on leave. */
function useHover(focus: Focus) {
  const setFocus = useStore((s) => s.setFocus);
  return {
    onMouseEnter: () => setFocus(focus),
    onMouseLeave: () => setFocus({ kind: 'none' }),
  };
}

interface Linked {
  attr: 'lit' | 'dim' | undefined;
  here: number;
}

/** Lit/dim state of a developer or repo row while another panel holds focus. */
function useLinked(match: (t: { repo: string; developers: string[] }) => boolean): Linked {
  const lit = useLit();
  const focusKind = useStore((s) => s.focus.kind);
  const tasks = useStore((s) => s.tasks);
  if (!lit.active || OWN_KINDS.has(focusKind)) return { attr: undefined, here: 0 };
  let here = 0;
  for (const [k, t] of tasks) if (lit.tasks.has(k) && match(t)) here++;
  return { attr: here > 0 ? 'lit' : 'dim', here };
}

function Here({ n }: { n: number }) {
  return n > 0 ? <span className="explorer-here">{n} here</span> : null;
}

function RepoRow({ repo, count }: { repo: string; count: number }) {
  const selected = useStore((s) => s.filters.repos.includes(repo));
  const toggleRepo = useStore((s) => s.toggleRepo);
  const hover = useHover({ kind: 'repo', key: repo });
  const linked = useLinked((t) => t.repo === repo);
  return (
    <button
      type="button"
      className="explorer-row explorer-repo"
      aria-pressed={selected}
      data-focus={linked.attr}
      onClick={() => toggleRepo(repo)}
      {...hover}
    >
      <span className="explorer-label">{repo}</span>
      <Here n={linked.here} />
      <span className="explorer-count">{count}</span>
    </button>
  );
}

function TeamGroup({ name, count, repos }: { name: string; count: number; repos: string[] }) {
  const [open, setOpen] = useState(true);
  const selected = useStore((s) => s.filters.team === name);
  const setFilters = useStore((s) => s.setFilters);
  const repoCounts = openCountByRepo(useStore());
  const hover = useHover({ kind: 'team', name });
  return (
    <li>
      <div className="explorer-team">
        <button
          type="button"
          className="explorer-chevron"
          aria-expanded={open}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${name}`}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '▾' : '▸'}
        </button>
        <button
          type="button"
          className="explorer-row"
          aria-pressed={selected}
          onClick={() => setFilters({ team: selected ? undefined : name })}
          {...hover}
        >
          <span className="explorer-label">{name}</span>
          <span className="explorer-count">{count}</span>
        </button>
      </div>
      {open && (
        <ul className="explorer-list explorer-nested">
          {repos.map((r) => (
            <li key={r}>
              <RepoRow repo={r} count={repoCounts.get(r) ?? 0} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function OtherGroup({ repos }: { repos: string[] }) {
  const [open, setOpen] = useState(true);
  const repoCounts = openCountByRepo(useStore());
  return (
    <li>
      <div className="explorer-team">
        <button
          type="button"
          className="explorer-chevron"
          aria-expanded={open}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${OTHER}`}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '▾' : '▸'}
        </button>
        <span className="explorer-row explorer-static">
          <span className="explorer-label">{OTHER}</span>
        </span>
      </div>
      {open && (
        <ul className="explorer-list explorer-nested">
          {repos.map((r) => (
            <li key={r}>
              <RepoRow repo={r} count={repoCounts.get(r) ?? 0} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function DeveloperRow({
  subject,
  active,
  title,
}: {
  subject: string;
  active: boolean;
  title: string;
}) {
  const state = useStore();
  const hover = useHover({ kind: 'developer', subject });
  const linked = useLinked((t) => t.developers.includes(subject));
  return (
    <button
      type="button"
      className="explorer-row"
      aria-pressed={state.filters.developers.includes(subject)}
      data-focus={linked.attr}
      onClick={() => state.toggleDeveloper(subject)}
      {...hover}
    >
      <Avatar subject={subject} />
      <span className="explorer-label">{subject}</span>
      <Here n={linked.here} />
      <span
        className={`explorer-dot${active ? ' explorer-dot-active' : ''}`}
        title={title}
        role="img"
        aria-label={title}
      />
      <span className="explorer-count" title="work in progress">
        {wipCount(state, subject)}
      </span>
    </button>
  );
}

function Developers() {
  const now = useNow(30000);
  const state = useStore();
  const rows = state.developers
    .map((d) => ({ d, active: presence(state, d.subject, now) === 'active' }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.d.subject.localeCompare(b.d.subject));
  return (
    <ul className="explorer-list">
      {rows.map(({ d, active }) => {
        const at = state.lastEventAt.get(d.subject) ?? d.lastEventAt ?? d.lastSeen;
        const title = active ? 'active' : at ? `last seen ${formatAgo(at, now)}` : 'idle';
        return (
          <li key={d.subject}>
            <DeveloperRow subject={d.subject} active={active} title={title} />
          </li>
        );
      })}
    </ul>
  );
}

export function ExplorerPanel() {
  const teams = useStore((s) => s.teams);
  const repos = useStore((s) => s.repos);
  const teamCounts = openCountByTeam(useStore());
  const filters = useStore((s) => s.filters);
  const workflow = useStore((s) => s.queueWorkflow);
  const clearFilters = useStore((s) => s.clearFilters);
  const sorted = [...teams].sort((a, b) => a.name.localeCompare(b.name));
  const inTeam = new Set(teams.flatMap((t) => t.repos));
  const other = repos
    .map((r) => r.key)
    .filter((k) => !inTeam.has(k))
    .sort();
  const hasFilter =
    !!workflow ||
    !!filters.team ||
    filters.repos.length > 0 ||
    filters.developers.length > 0 ||
    filters.states.length > 0 ||
    !!filters.from ||
    !!filters.to;
  return (
    <div data-testid="panel-explorer" className="explorer">
      {hasFilter && (
        <button type="button" className="explorer-clear" onClick={clearFilters}>
          Clear filters
        </button>
      )}
      <h3 className="explorer-heading">Teams and repos</h3>
      <ul className="explorer-list">
        {sorted.map((t) => (
          <TeamGroup
            key={t.name}
            name={t.name}
            count={teamCounts.get(t.name) ?? 0}
            repos={[...t.repos].sort()}
          />
        ))}
        {other.length > 0 && <OtherGroup repos={other} />}
      </ul>
      <h3 className="explorer-heading">Developers</h3>
      <Developers />
      <h3 className="explorer-heading">Saved views</h3>
      <SavedViewsSection />
    </div>
  );
}
