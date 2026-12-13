import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TaskSummary, WorkflowGraph } from '../../api/types';
import { formatDuration, outgoingRoutes } from '../../lib';
import { filterTasks, useStore, type Selection } from '../../state';
import { workflowLabel } from '../../state/workflows';
import { Button } from '../../ui';
import { assessment, guidance } from '../queue/attention';
import { Journey } from './Journey';
import { keyOf, matching, oldest, PAGE_SIZE, PREVIEW, roomy, stages, type Stage } from './stages';
import { useSearchPages } from './useSearchPages';

type Level = 'Auto' | 'Summary' | 'Groups' | 'Stages' | 'Tasks';
type Detail = { task: TaskSummary } | { state: string };

function Connections({ graph, state }: { graph: WorkflowGraph; state: string }) {
  const incoming = graph.edges.filter((e) => e.to === state);
  const outgoing = [...(outgoingRoutes(graph).get(state)?.values() ?? [])];
  return (
    <section>
      <h3>Connections · {state}</h3>
      <p>Declared moves, including unused routes. These are not recorded task visits.</p>
      <h4>Incoming</h4>
      {incoming.length ? (
        <ul>
          {incoming.map((e) => (
            <li key={e.from}>{e.from === '*' ? 'Any active state' : e.from}</li>
          ))}
        </ul>
      ) : (
        'None'
      )}
      <h4>Outgoing</h4>
      {outgoing.length ? (
        <ul>
          {outgoing.map((e) => (
            <li key={e.to}>
              {e.to}
              {e.from === '*' && ' · from any active state'}
            </li>
          ))}
        </ul>
      ) : (
        'None'
      )}
    </section>
  );
}

function findPreview(viewport: HTMLElement | null, key?: string) {
  if (!viewport || !key) return;
  const buttons = viewport.querySelectorAll<HTMLButtonElement>('[data-task]');
  return Array.from(buttons).find((button) => button.dataset.task === key);
}

function Preview({ task, now }: { task: TaskSummary; now: Date }) {
  const request = assessment(task);
  const checks = guidance(task, now.getTime());
  return (
    <>
      <strong>
        {task.id} · {task.title}
      </strong>
      <span>
        {task.repo} · Contributors · {task.developers.join(', ') || 'Unknown'}
      </span>
      {request?.waitingOn && <span>Waiting on {request.waitingOn}</span>}
      {task.openBlocking > 0 && <span>{task.openBlocking} blocking findings</span>}
      {request?.status === 'blocked' && <span>{request.reason}</span>}
      {checks?.blockers.map((b, i) => (
        <span key={i}>
          {b.reason} · {b.next}
        </span>
      ))}
      {checks && (
        <span>
          {checks.who === 'human' ? 'Human' : 'Agent'} step · {checks.action}
        </span>
      )}
      {request?.next && <span>Next · {request.next}</span>}
      {!request && !checks && <span>Unassessed</span>}
    </>
  );
}

function StageRow({
  row,
  now,
  expanded,
  connections,
  selected,
  retainedTask,
  onToggle,
  onOpen,
}: {
  row: Stage;
  now: Date;
  expanded: boolean;
  connections: boolean;
  selected?: string;
  retainedTask?: string;
  onToggle: () => void;
  onOpen: (item: Detail, origin: HTMLElement) => void;
}) {
  const description = useId();
  const [all, setAll] = useState(false);
  const wait = oldest(row.tasks, now);
  const requests = row.tasks.filter((t) => assessment(t)?.waitingOn).length;
  const count = row.tasks.length;
  const preview = row.tasks.slice(0, all ? undefined : PREVIEW);
  // Reserve the final preview slot when live work pushes focus past the cutoff.
  if (!all && retainedTask && count > PREVIEW) {
    const index = row.tasks.findIndex((task) => keyOf(task) === retainedTask);
    if (index >= PREVIEW) preview[PREVIEW - 1] = row.tasks[index]!;
  }
  return (
    <section className="stage-row" data-state={row.name}>
      <div className="stage-line">
        <button
          type="button"
          className="stage-toggle"
          aria-expanded={expanded}
          onClick={onToggle}
          aria-label={row.name + ' · ' + count}
          aria-describedby={description}
        >
          <strong>
            <span aria-hidden="true">{expanded ? '▾' : '▸'}</span> {row.name} · {count}
          </strong>
          <span id={description}>
            {row.start && 'Start · '}
            {row.final
              ? 'Final'
              : count === 0
                ? 'Empty'
                : wait === null
                  ? 'Wait unknown'
                  : 'Oldest known entry · ' + formatDuration(wait) + ' ago'}
            {requests > 0 && ' · ' + requests + ' requested'}
          </span>
        </button>
        {connections && (
          <Button
            aria-label={'Connections for ' + row.name}
            onClick={(e) => onOpen({ state: row.name }, e.currentTarget)}
          >
            Connections
          </Button>
        )}
      </div>
      {expanded && (
        <div className="stage-tasks">
          {count === 0 && <span>No matching tasks</span>}
          {preview.map((t) => (
            <button
              type="button"
              key={keyOf(t)}
              data-task={keyOf(t)}
              aria-current={keyOf(t) === selected ? 'true' : undefined}
              onClick={(e) => onOpen({ task: t }, e.currentTarget)}
            >
              <Preview task={t} now={now} />
            </button>
          ))}
          {count > PREVIEW && (
            <Button aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer tasks' : 'Show remaining ' + (count - PREVIEW) + ' tasks'}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

export function Disclosure({
  graph,
  workflow,
  tasks,
  now,
  hidden,
  unavailable,
}: {
  graph: WorkflowGraph | null;
  workflow: string;
  tasks: TaskSummary[];
  now: Date;
  hidden: boolean;
  unavailable?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const origin = useRef<{ target: HTMLElement; scroll: number } | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const [level, setLevel] = useState<Level>('Auto');
  const [group, setGroup] = useState<string | null | undefined>(null);
  const [query, setQuery] = useState('');
  const [empty, setEmpty] = useState(false);
  const [offset, setOffset] = useState(0);
  const [expanded, setExpanded] = useState(new Map<string, boolean>());
  const [opened, setOpened] = useState<{ item: Detail; owner: Selection; visible: boolean }>();
  const [focused, setFocused] = useState<{ name: string; inTasks: boolean; task?: string }>();
  const selection = useStore((s) => s.selection);
  const setSelection = useStore((s) => s.setSelection);
  const stored = useStore((s) => s.tasks);
  const filters = useStore((s) => s.filters);
  const teams = useStore((s) => s.teams);
  // A new shared selection supersedes local detail, even while Stages is hidden.
  // Keep the search result for Back when it lives beyond the snapshot cap.
  const active = opened?.owner === selection ? opened : undefined;
  const detail = active?.visible ? active.item : null;
  const fallback = active && 'task' in active.item ? active.item.task : undefined;
  const searching = !!query.trim();
  const extra = useSearchPages(searching);
  // Retain a refreshed continuation result even if the new state filters it
  // out or the user clears search. The live snapshot remains authoritative.
  if (active && fallback && selection.kind === 'task' && !stored.has(selection.key)) {
    const refreshed = extra.rows?.find((row) => keyOf(row) === selection.key);
    if (refreshed && refreshed !== fallback) setOpened({ ...active, item: { task: refreshed } });
  }
  const selected = selection.kind === 'task' ? (stored.get(selection.key) ?? fallback) : undefined;
  const pinned = selected && workflowLabel(selected.workflow) === workflow ? selected : undefined;
  const outside = pinned && !filterTasks([pinned], filters, teams).length;
  useLayoutEffect(() => {
    const el = panel.current!;
    const measure = () => setWide((previous) => roomy(previous, el.clientWidth, el.clientHeight));
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  const all = useMemo(() => {
    const unique = new Map(tasks.map((t) => [keyOf(t), t]));
    if (extra.rows)
      for (const t of filterTasks(extra.rows, filters, teams)) {
        if (!stored.has(keyOf(t)) && workflowLabel(t.workflow) === workflow)
          unique.set(keyOf(t), t);
      }
    return stages(graph, [...unique.values()]);
  }, [graph, tasks, extra.rows, filters, teams, stored, workflow]);
  const groups = new Map<string | undefined, Stage[]>();
  for (const row of all) {
    if (!groups.has(row.group)) groups.set(row.group, []);
    groups.get(row.group)!.push(row);
  }
  const grouped = groups.size > 1 || (!groups.has(undefined) && groups.size > 0);
  const chosen = group !== null && groups.has(group) ? groups.get(group)! : all;
  const matches = searching ? matching(all, query, now.getTime()) : chosen;
  const occupied = matches.filter((r) => r.tasks.length);
  const showEmpty = empty || !occupied.length || searching || matches.length <= PAGE_SIZE;
  const rows = showEmpty ? matches : occupied;
  // Keep the keyed row mounted if a live update shifts its page boundary.
  const index = focused
    ? rows.findIndex((row) =>
        focused.task ? row.tasks.some((t) => keyOf(t) === focused.task) : row.name === focused.name,
      )
    : -1;
  const focusedRow = rows[index];
  const start = Math.min(
    index < 0 ? offset : Math.floor(index / PAGE_SIZE) * PAGE_SIZE,
    Math.max(0, Math.floor((rows.length - 1) / PAGE_SIZE) * PAGE_SIZE),
  );
  useLayoutEffect(() => {
    if (focused && !hidden && !detail && document.activeElement === document.body) {
      // Moving between stages remounts the button. A collapsed destination
      // keeps its explicit setting, and a filtered-out match returns to search.
      const match = findPreview(viewport.current, focused.task);
      const toggles = viewport.current?.querySelectorAll<HTMLButtonElement>('.stage-toggle');
      (match ?? toggles?.[index - start] ?? search.current)?.focus();
    }
  }, [start, focused, hidden, detail, index, focusedRow]);
  useLayoutEffect(() => {
    const target = document.activeElement;
    if (focused && target && viewport.current?.contains(target)) {
      target.scrollIntoView({ block: 'nearest' });
    }
  }, [start, wide, focused]);
  const compact = all.length > PAGE_SIZE || tasks.length > 25;
  const autoTasks = wide && (!compact || tasks.length <= 2);
  const current = searching
    ? 'Tasks'
    : level === 'Auto'
      ? autoTasks
        ? 'Tasks'
        : 'Stages'
      : level === 'Groups' && !grouped
        ? 'Stages'
        : level;
  const open = (item: Detail, source: HTMLElement) => {
    origin.current = { target: source, scroll: viewport.current?.scrollTop ?? 0 };
    if ('task' in item && source.hasAttribute('data-task')) {
      setExpanded((previous) => new Map(previous).set(item.task.state, true));
    }
    const owner: Selection =
      'task' in item
        ? { kind: 'task', key: keyOf(item.task) }
        : { kind: 'state', workflow, state: item.state };
    setOpened({ item, owner, visible: true });
    setSelection(owner);
  };
  const close = () => setOpened((prev) => prev && { ...prev, visible: false });
  const owner = active?.owner;
  const visible = active?.visible;
  useLayoutEffect(() => {
    if (!owner) origin.current = null;
    if (hidden) return;
    if (visible) back.current?.focus();
    else if (origin.current) {
      const { target, scroll } = origin.current;
      if (viewport.current) viewport.current.scrollTop = scroll;
      origin.current = null;
      if (target.isConnected) target.focus({ preventScroll: true });
      else (findPreview(viewport.current, target.dataset.task) ?? search.current)?.focus();
    }
  }, [owner, visible, hidden]);

  return (
    <div hidden={hidden} className="disclosure" ref={panel} data-level={current}>
      <div ref={viewport} className="stage-scroll" hidden={!!detail}>
        {unavailable && <p>{unavailable}</p>}
        <div className="stage-controls">
          <input
            ref={search}
            onFocus={() => setFocused(undefined)}
            type="search"
            aria-label="Search workflow"
            placeholder="State, task, ID or reviewer"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOffset(0);
              setExpanded(new Map());
            }}
          />
          <label>
            Detail{' '}
            <select
              aria-label="Workflow detail"
              value={level === 'Groups' && !grouped ? 'Auto' : level}
              onChange={(e) => {
                setLevel(e.target.value as Level);
                setGroup(null);
                setQuery('');
                setOffset(0);
                setExpanded(new Map());
              }}
            >
              <option value="Auto">Auto · {autoTasks ? 'Tasks' : 'Stages'}</option>
              <option>Summary</option>
              {grouped && <option>Groups</option>}
              <option>Stages</option>
              <option>Tasks</option>
            </select>
          </label>
        </div>
        {pinned && (
          <Button className="stage-pinned" onClick={(e) => open({ task: pinned }, e.currentTarget)}>
            Selected · {pinned.id} · {pinned.state}
            {outside && ' · Outside filters'}
          </Button>
        )}
        {extra.pending && <p role="status">Searching later pages…</p>}
        {extra.failed && <p role="status">Search incomplete. Later pages unavailable.</p>}
        {current === 'Summary' ? (
          <section>
            <h3>
              {tasks.length} tasks · {occupied.length} occupied stages
            </h3>
            <p>
              {all.length} stages {graph && '· ' + graph.edges.length + ' declared transitions'}
            </p>
            <Button onClick={() => setLevel(grouped ? 'Groups' : 'Stages')}>
              Open {grouped ? 'groups' : 'stages'}
            </Button>
          </section>
        ) : current === 'Groups' ? (
          <div className="stage-groups">
            {[...groups].map(([name, items]) => (
              <Button
                key={JSON.stringify([name])}
                onClick={() => {
                  setGroup(name);
                  setLevel('Stages');
                  setOffset(0);
                  setEmpty(true);
                }}
              >
                {name ?? 'Ungrouped'} · {items.length} stages ·{' '}
                {items.reduce((sum, r) => sum + r.tasks.length, 0)} tasks
              </Button>
            ))}
          </div>
        ) : (
          <>
            <div className="stage-results">
              {group !== null && groups.has(group) && !searching && (
                <Button
                  onClick={() => {
                    setGroup(null);
                    setLevel('Groups');
                    setOffset(0);
                  }}
                >
                  All groups · {group ?? 'Ungrouped'}
                </Button>
              )}
              <span role="status">
                {searching &&
                  matches.reduce((n, r) => n + r.tasks.length, 0) + ' matching tasks · '}
                {rows.length
                  ? start + 1 + '–' + Math.min(start + PAGE_SIZE, rows.length) + ' of '
                  : ''}
                {rows.length} stages
              </span>
              {!searching &&
                matches.length > PAGE_SIZE &&
                occupied.length > 0 &&
                matches.length !== occupied.length && (
                  <label>
                    <input
                      type="checkbox"
                      checked={empty}
                      onChange={(e) => {
                        setEmpty(e.target.checked);
                        setOffset(0);
                      }}
                    />{' '}
                    Show empty stages
                  </label>
                )}
              {rows.length > PAGE_SIZE && (
                <>
                  <Button disabled={!start} onClick={() => setOffset(start - PAGE_SIZE)}>
                    Previous stages
                  </Button>
                  <Button
                    disabled={start + PAGE_SIZE >= rows.length}
                    onClick={() => setOffset(start + PAGE_SIZE)}
                  >
                    Next stages
                  </Button>
                </>
              )}
            </div>
            {!rows.length && <p>No matches in this scope.</p>}
            <div
              onFocus={(e) => {
                const name = e.target.closest<HTMLElement>('[data-state]')?.dataset.state;
                if (name !== undefined)
                  setFocused({
                    name,
                    inTasks: !!e.target.closest('.stage-tasks'),
                    task: e.target.dataset.task,
                  });
              }}
              onBlur={() => {
                setOffset(start);
                setFocused(undefined);
              }}
            >
              {rows.slice(start, start + PAGE_SIZE).map((row) => {
                const isOpen =
                  expanded.get(row.name) ??
                  (current === 'Tasks' ||
                    (focusedRow === row &&
                      !!focused?.inTasks &&
                      (level === 'Auto' || !!focused.task)));
                return (
                  <StageRow
                    key={row.name}
                    row={row}
                    now={now}
                    expanded={isOpen}
                    selected={pinned && keyOf(pinned)}
                    retainedTask={
                      (focusedRow === row ? focused?.task : undefined) ??
                      (active && pinned?.state === row.name ? keyOf(pinned) : undefined)
                    }
                    connections={!!graph}
                    onOpen={open}
                    onToggle={() => {
                      setExpanded((prev) => new Map(prev).set(row.name, !isOpen));
                      setSelection({ kind: 'state', workflow, state: row.name });
                    }}
                  />
                );
              })}
            </div>
          </>
        )}
      </div>
      {detail && (
        <div
          className="stage-scroll"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              close();
            }
          }}
        >
          <button type="button" className="ui-btn" ref={back} onClick={close}>
            Back to stages
          </button>
          {'task' in detail ? (
            <>
              {outside && <p role="status">Outside the current loaded filters</p>}
              <Journey task={detail.task} now={now} />
            </>
          ) : graph ? (
            <Connections graph={graph} state={detail.state} />
          ) : (
            <p>Connections unavailable.</p>
          )}
        </div>
      )}
    </div>
  );
}
