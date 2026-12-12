import { dashboardPath } from '../../shell/home';
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { api } from '../../api/client';
import { taskKey, type TaskKey, type OverviewMode, type OverviewPage } from '../../api/types';
import { useStore } from '../../state';
import { useTheme } from '../../theme';
import { formatAgo, useNow } from '../../lib';
import { Mark } from '../../ui';
import { Decision, WorkflowDecision, Details } from './index';
import { workflowLabel } from './model';
import './overview.css';

const labels = {
  attention: 'Needs attention',
  mine: 'Waiting on me',
  blocked: 'Blocked steps',
  blocking: 'Blocking findings',
  unknown: 'Unassessed',
  all: 'All tasks',
};
const modes = Object.keys(labels) as OverviewMode[];
const taskFromURL = () => {
  const key = new URLSearchParams(location.search).get('task');
  return key && key.lastIndexOf('/') > 0 && !key.endsWith('/') ? (key as TaskKey) : null;
};

export function Overview() {
  useTheme();
  const [params] = useState(() => {
    const q = new URLSearchParams(location.search);
    q.delete('task');
    return q;
  });
  const mode = modes.find((k) => params.get('queue') === k) ?? 'attention';
  const workflow = params.get('workflow') || undefined;
  const [query] = useState(() => ({
    team: params.get('team'),
    repo: params.getAll('repo'),
    developer: params.getAll('dev'),
    state: params.getAll('state'),
    workflow,
    queue: mode,
    limit: 40,
  }));
  const [data, setData] = useState<OverviewPage>();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [changed, setChanged] = useState(false);
  const [retry, setRetry] = useState(0);
  const [id, setId] = useState(taskFromURL);
  const main = useRef<HTMLElement>(null);
  const origin = useRef<{ link: HTMLElement; scroll: number } | null>(null);
  const snapshot = useRef<OverviewPage | undefined>(undefined);
  // Preserve the reader's place when the selected task leaves the queue.
  const lastOpened = useRef<TaskKey | null>(null);
  const restore = useRef<TaskKey[] | null>(null);
  const request = useRef(0);
  // Keep the cursor that originally loaded each page so later rows can
  // renew their evidence without walking the entire queue every poll.
  const pages = useRef<{ offset: number; cursor: string }[]>([]);
  const now = useNow(2000);
  function href(queue: OverviewMode, scope = workflow, key?: TaskKey) {
    const q = new URLSearchParams(params);
    q.set('queue', queue);
    if (scope) q.set('workflow', scope);
    else q.delete('workflow');
    if (key) q.set('task', key);
    return '/overview?' + q;
  }
  const open = (key: TaskKey) => {
    if (!id) lastOpened.current = key;
    if (!id)
      origin.current = {
        link: document.activeElement as HTMLElement,
        scroll: main.current!.scrollTop,
      };
    history.pushState({ depth: (history.state?.depth ?? 0) + 1 }, '', href(mode, workflow, key));
    setId(key);
  };
  function follow(e: MouseEvent<HTMLAnchorElement>, key: TaskKey) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    open(key);
  }
  useLayoutEffect(() => {
    if (id) {
      main.current!.scrollTop = 0;
      main.current?.querySelector('h1')?.focus({ preventScroll: true });
    } else if (origin.current) {
      main.current!.scrollTop = origin.current.scroll;
      origin.current.link.focus({ preventScroll: true });
      origin.current = null;
    }
  }, [id]);
  useEffect(() => {
    if (id && useStore.getState().workflows === 'unavailable')
      void api
        .getWorkflows()
        .then((workflows) => useStore.setState({ workflows }))
        .catch(() => {});
  }, [id]);

  useLayoutEffect(() => {
    if (!restore.current || !data || id) return;
    const rows = new Map(data.items.map((item, i) => [taskKey(item.repo, item.id), i]));
    const survivor = restore.current.find((key) => rows.has(key));
    const el = main.current;
    const link = survivor
      ? el?.querySelectorAll<HTMLAnchorElement>('.queue-list a').item(rows.get(survivor)!)
      : null;
    (link ?? el?.querySelector<HTMLElement>('#overview-results'))?.focus();
    restore.current = null;
  }, [data, id]);

  async function read(kind: 'initial' | 'refresh' | 'poll' | 'more') {
    const token = ++request.current;
    const before = snapshot.current;
    const more = kind === 'more';
    if (kind !== 'poll') setPending(true);
    try {
      const cursor = more ? before?.next : undefined;
      const page = await api.getOverview({ ...query, cursor });
      if (request.current !== token) return;
      if (before && kind !== 'refresh') {
        const fetched = [page];
        if (kind === 'poll' && main.current) {
          const links = main.current.querySelectorAll<HTMLAnchorElement>('.queue-list a');
          const visible = pages.current.filter(({ offset }, index) => {
            const first = links.item(offset);
            const last = links.item((pages.current[index + 1]?.offset ?? links.length) - 1);
            return (
              first &&
              last &&
              first.getBoundingClientRect().top < window.innerHeight &&
              last.getBoundingClientRect().bottom > 0
            );
          });
          const later = await Promise.all(
            visible.map((p) => api.getOverview({ ...query, cursor: p.cursor })),
          );
          if (request.current !== token) return;
          fetched.push(...later);
        }
        const reordered = fetched.some((p) => p.revision !== before.revision);
        if (reordered || !more) {
          // Defer membership and ordering only. Don't keep a positive
          // assertion for a task we can no longer match to a fresh row.
          const fresh = new Map(
            fetched.flatMap((p) => p.items.map((t) => [taskKey(t.repo, t.id), t] as const)),
          );
          const items = before.items.map(
            (t) =>
              fresh.get(taskKey(t.repo, t.id)) ??
              (reordered ? { ...t, attention: undefined, guidance: undefined } : t),
          );
          const next = { ...(reordered ? before : page), items, next: before.next };
          snapshot.current = next;
          setData(next);
          setChanged(reordered);
          setFailed(false);
          return;
        }
        if (cursor) pages.current.push({ offset: before.items.length, cursor });
        page.items = [...before.items, ...page.items];
      } else pages.current = [];
      setFailed(false);
      setChanged(false);
      snapshot.current = page;
      setData(page);
      if (kind === 'refresh') {
        const keys = before?.items.map((item) => taskKey(item.repo, item.id)) ?? [];
        const index = lastOpened.current ? keys.indexOf(lastOpened.current) : -1;
        if (index >= 0) restore.current = keys.slice(index);
        else main.current!.scrollTop = 0;
      }
      if (more)
        requestAnimationFrame(() =>
          main.current
            ?.querySelectorAll<HTMLAnchorElement>('.queue-list a')
            .item(before!.items.length)
            ?.focus(),
        );
    } catch {
      if (token === request.current) setFailed(true);
    } finally {
      if (token === request.current) setPending(false);
    }
  }
  const reader = useRef(read);
  useLayoutEffect(() => {
    reader.current = read;
  });
  useEffect(() => {
    const pop = () => setId(taskFromURL());
    const invalidate = () => {
      request.current += 1;
    };
    window.addEventListener('popstate', pop);
    void reader.current('initial');
    return () => {
      invalidate();
      window.removeEventListener('popstate', pop);
    };
  }, []);
  useEffect(() => {
    if (pending) return;
    let polling = false;
    const poll = async () => {
      if (document.hidden || polling) return;
      polling = true;
      await reader.current('poll');
      polling = false;
    };
    const timer = setInterval(poll, 30000);
    window.addEventListener('online', poll);
    document.addEventListener('visibilitychange', poll);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', poll);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [pending]);
  const total = (k: OverviewMode) => data?.groups.reduce((sum, g) => sum + g[k], 0) ?? 0;
  const queueParams = new URLSearchParams(params);
  queueParams.set('queue', mode);
  const dashboardParams = new URLSearchParams();
  for (const key of ['team', 'repo', 'dev', 'state', 'workflow'])
    for (const value of params.getAll(key)) dashboardParams.append(key, value);
  if (params.has('queue')) {
    dashboardParams.set('overviewQueue', mode);
    queueParams.set('overviewQueue', mode);
  }
  const dashboard = dashboardPath + (dashboardParams.size ? '?' + dashboardParams : '');
  const scope = [...params].filter(([key]) => key !== 'queue');
  return (
    <main className="queue overview" ref={main}>
      <div className="queue-wrap">
        <nav>
          <Mark />
          {id ? (
            <button
              onClick={() => {
                if (history.state?.depth && origin.current) history.go(-history.state.depth);
                else {
                  history.replaceState(null, '', href(mode));
                  setId(null);
                }
              }}
            >
              ← Overview
            </button>
          ) : (
            <>
              <a href={dashboard}>Dashboard</a>
              <a href={'/queue?' + queueParams}>Queue</a>
              <button disabled={pending} onClick={() => void read('refresh')}>
                {pending ? 'Loading…' : 'Refresh'}
              </button>
            </>
          )}
        </nav>
        {id && (
          <Details
            key={id + ':' + retry}
            id={id}
            onOpen={open}
            overview
            onRetry={() => setRetry((r) => r + 1)}
            fromAttention={
              (mode === 'attention' && data?.items.some((t) => taskKey(t.repo, t.id) === id)) ||
              data?.groups.some(
                (g) => g.firstRepo && g.firstId && taskKey(g.firstRepo, g.firstId) === id,
              )
            }
          />
        )}
        <div hidden={!!id}>
          <h1>Overview</h1>
          <div className="overview-scope">
            {scope.length ? (
              <>
                {' '}
                {scope.map(([key, value], i) => (
                  <span key={i}>
                    {key} · {value}
                  </span>
                ))}
                <a href="/overview">Clear filters</a>
              </>
            ) : (
              'All visible repositories'
            )}
            {data && <span>Updated {new Date(data.asOf).toLocaleTimeString()}</span>}
          </div>
          {failed && (
            <p role="alert">
              Couldn’t load the overview. {data && 'Showing the previous results.'}{' '}
              <button onClick={() => void read('refresh')}>Retry</button>
            </p>
          )}
          {changed && (
            <p role="status">
              Results have changed.{' '}
              <button onClick={() => void read('refresh')}>Show updates</button> to refresh the
              order and counts.
            </p>
          )}
          {!data && !failed && <p role="status">Loading overview…</p>}
          {data && (
            <>
              <div className="overview-totals">
                {modes.map((k) => (
                  <a key={k} href={href(k)} aria-current={mode === k ? 'page' : undefined}>
                    <span>{labels[k]}</span>
                    <strong>{total(k)}</strong>
                  </a>
                ))}
              </div>
              <p className="queue-context">
                Counts can overlap. Unassessed tasks have no current workflow check or review
                request.
              </p>
              {data.groups.length > 0 && (
                <section>
                  <h2>Workflows</h2>
                  {data.groups.map((g) => {
                    const label = workflowLabel(g);
                    const first = g.firstRepo && g.firstId ? taskKey(g.firstRepo, g.firstId) : null;
                    return (
                      <div key={label} className="overview-group">
                        <div>
                          <a href={href('all', label)}>{label}</a>
                          {first && (
                            <small>
                              <a
                                aria-label={'Open first task needing attention in ' + label}
                                href={href(mode, workflow, first)}
                                onClick={(e) => follow(e, first)}
                              >
                                Open first task needing attention
                              </a>
                            </small>
                          )}
                          {g.oldest && <small>Oldest request · {formatAgo(g.oldest, now)}</small>}
                        </div>
                        <div>
                          {modes.map(
                            (k) =>
                              g[k] > 0 && (
                                <a
                                  key={k}
                                  aria-label={labels[k] + ' ' + g[k] + ' · ' + label}
                                  href={href(k, label)}
                                >
                                  {labels[k]} <b>{g[k]}</b>
                                </a>
                              ),
                          )}
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}
              <section>
                <h2 tabIndex={-1} id="overview-results">
                  {labels[mode]}
                </h2>
                <p className="queue-context">
                  {data.items.length} of {total(mode)} tasks
                </p>
                {!data.items.length && (
                  <p>
                    {!total('all') ? (
                      'No visible tasks in this scope.'
                    ) : mode === 'attention' && total('unknown') > 0 ? (
                      <>
                        No confirmed matches.{' '}
                        <a href={href('unknown')}>
                          Review {total('unknown')} unassessed{' '}
                          {total('unknown') === 1 ? 'task' : 'tasks'}
                        </a>
                      </>
                    ) : (
                      <>
                        No tasks match this queue.{' '}
                        <a href={href('all')}>
                          View all {total('all')} {total('all') === 1 ? 'task' : 'tasks'} in scope
                        </a>
                      </>
                    )}
                  </p>
                )}
                <ul className="queue-list">
                  {data.items.map((t) => {
                    const key = taskKey(t.repo, t.id);
                    return (
                      <li key={key}>
                        <a href={href(mode, workflow, key)} onClick={(e) => follow(e, key)}>
                          <span>
                            <small>
                              {t.repo} · {t.short || t.id} · {workflowLabel(t.workflow)}
                            </small>
                            <strong>{t.title}</strong>
                          </span>
                          <span>
                            {t.state}
                            <Decision task={t} now={now} detail />
                            <WorkflowDecision task={t} now={now} />
                            {!t.attention && !t.guidance && <small>Assessment unavailable</small>}
                          </span>
                          <span className={t.openBlocking ? 'queue-alert' : ''}>
                            {t.openBlocking} blocking{' '}
                            {t.openBlocking === 1 ? 'finding' : 'findings'}
                            <small>Updated {formatAgo(t.updated, now)}</small>
                          </span>
                          <span aria-hidden>›</span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
                {data.next && (
                  <button
                    disabled={pending}
                    onClick={() => void read(changed ? 'refresh' : 'more')}
                  >
                    {changed ? 'Refresh results' : pending ? 'Loading…' : 'Load more'}
                  </button>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
