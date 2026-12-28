import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type RefObject,
} from 'react';
import { api, ApiError } from '../../api/client';
import { taskKey, type FlowSnapshot, type TaskSummary } from '../../api/types';
import { useTheme } from '../../theme';
import { Mark } from '../../ui';
import { TASKS_PER_PAGE } from './constants';
import { NeedsNewerHq, RetryNotice } from './PageStates';
import { TaskFilterBar } from './TaskFilterBar';
import { TaskRow } from './TaskRow';
import { flowHref, parseTaskFilters, tasksHref, useUrlFilters, type TaskFilters } from './url';
import './simpleflow.css';
import './tasks.css';

/** How long HQ's assessments, and so the statuses, hold. */
const ASSESSMENT_MS = 90_000;

interface List {
  /** The URL the rows were asked for with. */
  key: string;
  phase: 'loading' | 'loaded' | 'failed' | 'too-old';
  rows: TaskSummary[];
  next: string | null;
  /** When the first page arrived, and the request that brought it. */
  readAt: number;
  stamp: number;
  refreshing: boolean;
  stale: boolean;
  more: 'idle' | 'busy' | 'failed' | 'expired';
  hqVersion?: string;
}

const blank: List = {
  key: '',
  phase: 'loading',
  rows: [],
  next: null,
  readAt: 0,
  stamp: 0,
  refreshing: false,
  stale: false,
  more: 'idle',
};

async function readPage(filters: TaskFilters, cursor?: string) {
  const page = await api.getTasks({
    team: filters.team,
    repo: filters.repos,
    developer: filters.developers,
    state: filters.states,
    workflow: filters.workflow,
    status: filters.statuses,
    reason: filters.reasons,
    waiting_on: filters.waitingOn,
    with_status: true,
    limit: TASKS_PER_PAGE,
    cursor,
  });
  // An HQ that ignores `with_status` also ignores the filters.
  if (page.items.some((t) => !('status' in t)))
    throw new ApiError(400, 'UNKNOWN_PARAMETER', 'items have no status');
  return page;
}

/** The reason and person choices, read again when `reads` changes. */
function useChoices(filters: TaskFilters, reads: number): FlowSnapshot | undefined {
  const key = flowHref(filters);
  // The last choices stay until newer ones arrive.
  const [choices, setChoices] = useState<FlowSnapshot>();
  useEffect(() => {
    let live = true;
    const f = parseTaskFilters(key.split('?')[1] ?? '');
    api
      .getFlow({
        team: f.team,
        repo: f.repos,
        developer: f.developers,
        state: f.states,
        workflow: f.workflow,
      })
      .then(
        (page) => live && setChoices(page),
        () => {},
      );
    return () => {
      live = false;
    };
  }, [key, reads]);
  return choices;
}

/** A control that removes itself would leave the focus on the body. */
function useKeepFocus() {
  const heading = useRef<HTMLHeadingElement>(null);
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (focused.current?.isConnected === false && document.activeElement === document.body)
      heading.current!.focus();
  });
  return {
    heading,
    onFocus: (e: FocusEvent) => void (focused.current = e.target),
    onBlur: () => void (focused.current = null),
  };
}

export function TasksPage() {
  useTheme();
  const [filters, setFilters] = useUrlFilters(parseTaskFilters, tasksHref);
  const key = tasksHref(filters);
  const [reads, setReads] = useState(0);
  const choices = useChoices(filters, reads);
  const [list, setList] = useState(blank);
  const view = list.key === key ? list : blank;
  const [expired, setExpired] = useState(0);
  // Only the latest request may write its answer.
  const request = useRef(0);
  // The row to focus on the next answer, unless the reader has moved from `from` by then.
  const focusRow = useRef<{ row: number; from: RefObject<HTMLElement | null> } | null>(null);
  const reloadButton = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLUListElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);

  const tooOld = useCallback(async (asked: string, token: number) => {
    const hqVersion = await api.getHqHealth().then(
      (h) => h.version,
      () => undefined,
    );
    if (token === request.current) setList({ ...blank, key: asked, phase: 'too-old', hqVersion });
  }, []);

  const read = useCallback(
    async (asked: string) => {
      const token = ++request.current;
      try {
        const page = await readPage(parseTaskFilters(asked.split('?')[1] ?? ''));
        if (token !== request.current) return;
        setList({
          ...blank,
          key: asked,
          phase: 'loaded',
          rows: page.items,
          next: page.next,
          readAt: Date.now(),
          stamp: token,
        });
      } catch (error) {
        if (token !== request.current) return;
        if (error instanceof ApiError && error.code === 'UNKNOWN_PARAMETER')
          return tooOld(asked, token);
        setList((l) =>
          l.key === asked && l.phase === 'loaded'
            ? { ...l, refreshing: false, stale: true, more: 'idle' }
            : { ...blank, key: asked, phase: 'failed' },
        );
      }
    },
    [tooOld],
  );

  useEffect(() => {
    focusRow.current = null;
    void read(key);
  }, [key, read]);

  useEffect(() => {
    if (!view.stamp) return;
    const expire = () => setExpired(view.stamp);
    const timer = setTimeout(expire, ASSESSMENT_MS);
    // Timers stop while the machine sleeps, so also check the clock on return.
    const visible = () => {
      if (!document.hidden && Date.now() - view.readAt >= ASSESSMENT_MS) expire();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [view.stamp, view.readAt]);

  useLayoutEffect(() => {
    const wanted = focusRow.current;
    if (!wanted || !view.rows.length) return;
    focusRow.current = null;
    const on = document.activeElement;
    if (on !== document.body && on !== wanted.from.current) return;
    const links = results.current!.querySelectorAll('a');
    links[Math.min(wanted.row, links.length - 1)]?.focus();
  }, [view.rows]);

  // Load more and Reload from the start replace each other. Before useKeepFocus, which would
  // otherwise take the focus to the heading.
  useLayoutEffect(() => {
    if (document.activeElement !== document.body) return;
    if (view.more === 'expired') reloadButton.current!.focus();
    else if (view.refreshing && focusRow.current?.from === moreButton) moreButton.current?.focus();
  }, [view.more, view.refreshing]);
  const { heading, ...focusTracking } = useKeepFocus();

  async function loadMore() {
    if (view.more === 'busy' || view.refreshing || !view.next) return;
    const token = ++request.current;
    const first = view.rows.length;
    setList((l) => ({ ...l, more: 'busy' }));
    try {
      const page = await readPage(filters, view.next);
      if (token !== request.current) return;
      const seen = new Set(view.rows.map((t) => taskKey(t.repo, t.id)));
      const added = page.items.filter((t) => !seen.has(taskKey(t.repo, t.id)));
      focusRow.current = { row: first, from: moreButton };
      setList((l) => ({ ...l, rows: [...l.rows, ...added], next: page.next, more: 'idle' }));
    } catch (error) {
      if (token !== request.current) return;
      if (error instanceof ApiError && error.code === 'UNKNOWN_PARAMETER')
        return tooOld(key, token);
      const invalid = error instanceof ApiError && error.code === 'INVALID_CURSOR';
      setList((l) => ({ ...l, more: invalid ? 'expired' : 'failed' }));
    }
  }

  // `from` is where the focus is handed when the control that was used goes away.
  const reload = (from: RefObject<HTMLElement | null> = heading) => {
    focusRow.current = { row: 0, from };
    setList((l) =>
      l.key === key && l.phase === 'loaded'
        ? { ...l, refreshing: true, stale: false, more: 'idle' }
        : blank,
    );
    setReads((n) => n + 1);
    void read(key);
  };
  const { phase, rows, next } = view;
  const filtered = key !== tasksHref();
  const time = view.readAt && new Date(view.readAt).toLocaleTimeString();
  return (
    <main className="sf" {...focusTracking}>
      <div className="sf-wrap">
        <nav className="sf-nav">
          <Mark />
          <a href={flowHref(filters)}>Flow</a>
        </nav>
        <h1 ref={heading} tabIndex={-1}>
          Tasks
        </h1>
        <TaskFilterBar filters={filters} setFilters={setFilters} choices={choices} />
        {phase === 'loading' && <p role="status">Loading…</p>}
        {phase === 'failed' && (
          <RetryNotice message="Couldn’t load tasks." onRetry={() => reload()} />
        )}
        {phase === 'too-old' && <NeedsNewerHq version={view.hqVersion} />}
        {phase === 'loaded' && (
          <div aria-busy={view.refreshing}>
            <div className="sf-scope">
              {(rows.length > 0 || next) && (
                <span>
                  {next
                    ? `${rows.length} loaded, more available`
                    : `${rows.length} ${rows.length === 1 ? 'task' : 'tasks'}`}
                </span>
              )}
              <span className="sf-time">{`Read at ${time}`}</span>
            </div>
            {view.stale && (
              <RetryNotice
                message={`Couldn’t refresh. This list is old, from ${time}.`}
                onRetry={() => reload()}
              />
            )}
            {expired === view.stamp && (
              <p className="sf-notice" role="status">
                Statuses may have changed since this list was read.{' '}
                <button type="button" onClick={() => reload()}>
                  Refresh
                </button>
              </p>
            )}
            {!rows.length && !next && (
              <p>
                No task matches.{' '}
                {filtered && (
                  <button
                    type="button"
                    onClick={() =>
                      setFilters({
                        repos: [],
                        developers: [],
                        states: [],
                        statuses: [],
                        reasons: [],
                        waitingOn: [],
                      })
                    }
                  >
                    Clear filters
                  </button>
                )}
              </p>
            )}
            <ul ref={results} className="sf-tasks">
              {rows.map((t) => (
                <TaskRow key={taskKey(t.repo, t.id)} task={t} readAt={view.readAt} />
              ))}
            </ul>
            {view.more === 'failed' && (
              <RetryNotice
                message="Couldn’t load more."
                onRetry={() => {
                  // The notice goes away, so hand its focus to the button below.
                  moreButton.current!.focus();
                  void loadMore();
                }}
              />
            )}
            {view.more === 'expired' ? (
              <p className="sf-notice" role="alert">
                The list can’t be continued.{' '}
                <button ref={reloadButton} type="button" onClick={() => reload(moreButton)}>
                  Reload from the start
                </button>
              </p>
            ) : (
              next && (
                // Not `disabled`, which would drop the focus while the page is read.
                <button
                  ref={moreButton}
                  type="button"
                  aria-disabled={view.more === 'busy' || view.refreshing}
                  onClick={() => void loadMore()}
                >
                  Load more
                </button>
              )
            )}
          </div>
        )}
      </div>
    </main>
  );
}
