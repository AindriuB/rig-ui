import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { api } from '../../api/client';
import type { TaskDetail, TaskKey, TaskSummary } from '../../api/types';
import { formatAgo, formatDuration, isFixLoop, useNow } from '../../lib';
import { PrChip, TrackerChip, type PrRef } from '../../links';
import { since, taskOwner, tasksInState, useLit, useStore } from '../../state';
import { Avatar, Button, StateChip } from '../../ui';
import './inspector.css';

function splitKey(key: TaskKey): { repo: string; id: string } {
  const i = key.lastIndexOf('/');
  return { repo: key.slice(0, i), id: key.slice(i + 1) };
}

function compact(v: unknown): string {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function Item({ item, field }: { item: unknown; field: 'summary' | 'text' }) {
  const text = isRecord(item) ? item[field] : undefined;
  if (!isRecord(item) || typeof text !== 'string') {
    return <li className="insp-item">{compact(item)}</li>;
  }
  const meta = (['severity', 'status', 'path'] as const)
    .map((k) => item[k])
    .filter((v): v is string => typeof v === 'string' && v !== '');
  return (
    <li className="insp-item">
      <span>{text}</span>
      {meta.length > 0 && <span className="insp-meta"> {meta.join(' · ')}</span>}
    </li>
  );
}

function Items({
  title,
  items,
  field,
}: {
  title: string;
  items: unknown[];
  field: 'summary' | 'text';
}) {
  if (items.length === 0) return null;
  return (
    <section>
      <h4>{title}</h4>
      <ul className="insp-list">
        {items.map((it, i) => (
          <Item key={i} item={it} field={field} />
        ))}
      </ul>
    </section>
  );
}

function Routes({ workflow, state }: { workflow: string; state: string }) {
  const graph = useStore((s) =>
    s.workflows === 'unavailable' ? null : (s.workflows.find((w) => w.name === workflow) ?? null),
  );
  const setFocus = useStore((s) => s.setFocus);
  if (!graph) return null;
  const row = (e: { from: string; to: string; count: number }, dir: 'in' | 'out') => (
    <li
      key={`${e.from}-${e.to}`}
      className="insp-route"
      data-testid={`insp-route-${e.from}-${e.to}`}
      onMouseEnter={() => setFocus({ kind: 'edge', from: e.from, to: e.to })}
      onMouseLeave={() => setFocus({ kind: 'none' })}
    >
      <span>
        {dir === 'in' ? `from ${e.from === '*' ? 'any active state' : e.from}` : `to ${e.to}`}
      </span>
      {isFixLoop(graph, e.from, e.to) && <span className="insp-meta">sent back</span>}
      <span className="insp-age">{e.count}</span>
    </li>
  );
  const ins = graph.edges.filter((e) => e.to === state);
  const outs = graph.edges.filter((e) => e.from === state);
  return (
    <>
      <section>
        <h4>Comes in</h4>
        {ins.length ? (
          <ul className="insp-list">{ins.map((e) => row(e, 'in'))}</ul>
        ) : (
          <p className="insp-meta">Nothing. Tasks start here.</p>
        )}
      </section>
      <section>
        <h4>Goes out</h4>
        {outs.length ? (
          <ul className="insp-list">{outs.map((e) => row(e, 'out'))}</ul>
        ) : (
          <p className="insp-meta">Nothing. This is the end of the flow.</p>
        )}
      </section>
    </>
  );
}

function StateView({ workflow, state }: { workflow: string; state: string }) {
  const lit = useLit();
  const setFocus = useStore((s) => s.setFocus);
  const final = useStore((s) => {
    if (s.workflows === 'unavailable') return false;
    return (
      s.workflows.find((w) => w.name === workflow)?.states.find((x) => x.name === state)?.final ??
      false
    );
  });
  const tasks = useStore(useShallow((s) => tasksInState(s, workflow, state)));
  const sinceMap = useStore((s) => s.stateSince);
  const setSelection = useStore((s) => s.setSelection);
  const now = useNow(30_000);
  void sinceMap;
  return (
    <>
      <h3>
        <StateChip state={state} />
        <span>{tasks.length}</span>
      </h3>
      <h4>{final ? 'Recently done' : 'Here now, oldest first'}</h4>
      <ul className="insp-list">
        {tasks.map((t) => {
          const key: TaskKey = `${t.repo}/${t.id}`;
          return (
            <li key={key}>
              <button
                type="button"
                className="insp-row"
                data-focus={lit.active ? (lit.tasks.has(key) ? 'lit' : 'dim') : undefined}
                onMouseEnter={() => setFocus({ kind: 'task', key })}
                onMouseLeave={() => setFocus({ kind: 'none' })}
                onClick={() => {
                  // The row unmounts on selection, so mouseleave never fires.
                  setFocus({ kind: 'none' });
                  setSelection({ kind: 'task', key });
                }}
              >
                <Avatar subject={taskOwner(useStore.getState(), key)} />
                <span>{t.external?.split(':')[1] || t.short}</span>
                <span>{t.title}</span>
                <span className="insp-age">
                  {formatDuration(
                    (now.getTime() - Date.parse(since(useStore.getState(), t))) / 1000,
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <Routes workflow={workflow} state={state} />
    </>
  );
}

function useDetail(key: TaskKey): TaskDetail | null {
  const [loaded, setLoaded] = useState<{ key: string; detail: TaskDetail } | null>(null);
  useEffect(() => {
    // `api.getTask` takes no signal, so a changed selection discards the
    // response instead of cancelling the request.
    let stale = false;
    const { repo, id } = splitKey(key);
    api
      .getTask(id, repo)
      .then((detail) => {
        if (!stale) setLoaded({ key, detail });
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [key]);
  return loaded && loaded.key === key ? loaded.detail : null;
}

function TaskLink({ repo, id, label }: { repo: string; id: string; label: string }) {
  const setSelection = useStore((s) => s.setSelection);
  return (
    <button
      type="button"
      className="insp-link"
      onClick={() => setSelection({ kind: 'task', key: `${repo}/${id}` })}
    >
      {label}
    </button>
  );
}

function TaskView({ taskKey }: { taskKey: TaskKey }) {
  const stored = useStore((s) => s.tasks.get(taskKey));
  const stateSince = useStore((s) => s.stateSince.get(taskKey));
  const owner = useStore((s) => taskOwner(s, taskKey));
  const openRun = useStore((s) => s.openRun);
  const detail = useDetail(taskKey);
  const now = useNow(30_000);
  const t: TaskSummary | undefined = stored ?? detail ?? undefined;
  if (!t) return <p className="insp-hint">Loading {taskKey}…</p>;
  const sinceIso = stateSince ?? t.updated;
  const children = detail?.children ?? [];
  const rows: [string, React.ReactNode][] = [
    ['Repo', t.repo],
    ['ID', t.id],
    ['State', <StateChip key="s" state={t.state} />],
    ['Workflow', `${t.workflow.name} v${t.workflow.version}`],
    ['Owner', <Avatar key="o" subject={owner} />],
    ['Developers', t.developers.map((d) => <Avatar key={d} subject={d} />)],
    ['Rounds', t.rounds],
    ['Open findings', t.openFindings],
    ['Open blocking', t.openBlocking],
    ['Created', formatAgo(t.created, now)],
    ['Updated', formatAgo(t.updated, now)],
    ['In state', formatDuration((now.getTime() - Date.parse(sinceIso)) / 1000)],
  ];
  return (
    <>
      <h3>{t.title}</h3>
      <dl className="insp-kv">
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="insp-chips">
        <TrackerChip external={t.external} />
        <PrChip repo={t.repo} pr={t.pr as PrRef} />
      </div>
      {(t.parent || children.length > 0) && (
        <dl className="insp-kv">
          {t.parent && (
            <>
              <dt>Parent</dt>
              <dd>
                <TaskLink repo={t.repo} id={t.parent} label={t.parent} />
              </dd>
            </>
          )}
          {children.length > 0 && (
            <>
              <dt>Children</dt>
              <dd>
                {children.map((c) => (
                  <TaskLink
                    key={`${c.repo}/${c.id}`}
                    repo={c.repo}
                    id={c.id}
                    label={c.short || c.id}
                  />
                ))}
              </dd>
            </>
          )}
        </dl>
      )}
      <div>
        <Button onClick={() => openRun(taskKey)}>Open run</Button>
      </div>
      <Items title="Findings" items={detail?.findings ?? []} field="summary" />
      <Items title="Notes" items={detail?.notes ?? []} field="text" />
    </>
  );
}

export function InspectorPanel() {
  const selection = useStore((s) => s.selection);
  return (
    <div data-testid="panel-inspector" className="insp">
      {selection.kind === 'none' && <p className="insp-hint">Click a state or a task</p>}
      {selection.kind === 'state' && (
        <StateView workflow={selection.workflow} state={selection.state} />
      )}
      {selection.kind === 'task' && <TaskView key={selection.key} taskKey={selection.key} />}
    </div>
  );
}
