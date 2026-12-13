import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { taskKey, type TaskSummary } from '../../api/types';
import { formatDuration, parseExternal, useNow } from '../../lib';
import { PrChip, TrackerChip } from '../../links';
import { since, useStore, type AppState } from '../../state';
import { stateColour, usePrefersReducedMotion, useTheme } from '../../theme';
import { Avatar } from '../../ui';
import { buildLanes, UNASSIGNED } from './model';
import './lanes.css';

export const FLIP_MS = 300;

interface Pos {
  x: number;
  y: number;
}

function currentTranslate(el: HTMLElement): Pos {
  const t = getComputedStyle(el).transform;
  if (!t || t === 'none' || typeof DOMMatrixReadOnly === 'undefined') return { x: 0, y: 0 };
  const m = new DOMMatrixReadOnly(t);
  return { x: m.m41, y: m.m42 };
}

function LaneChip({
  task,
  snap,
  now,
  setRef,
}: {
  task: TaskSummary;
  snap: Pick<AppState, 'stateSince'>;
  now: Date;
  setRef: (key: string, el: HTMLElement | null) => void;
}) {
  const setSelection = useStore((s) => s.setSelection);
  const key = taskKey(task.repo, task.id);
  const ext = parseExternal(task.external);
  const seconds = (now.getTime() - Date.parse(since(snap as AppState, task))) / 1000;
  const select = () => setSelection({ kind: 'task', key });
  return (
    <div
      ref={(el) => setRef(key, el)}
      className="lane-chip"
      data-testid={`lane-chip-${key}`}
      data-state={task.state}
      role="button"
      tabIndex={0}
      title={task.title}
      onClick={select}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          select();
        }
      }}
    >
      <span className="lane-chip-key">
        {ext ? <TrackerChip external={task.external} /> : <span>{task.short}</span>}
      </span>
      {task.pr != null && <PrChip repo={task.repo} pr={task.pr as never} />}
      <span className="lane-chip-time">{formatDuration(seconds)}</span>
    </div>
  );
}

export function Lanes({ scope }: { scope?: string } = {}) {
  const tasks = useStore((s) => s.tasks);
  const lastActor = useStore((s) => s.lastActor);
  const workflows = useStore((s) => s.workflows);
  const selected = useStore((s) => s.queueWorkflow);
  const queueWorkflow = scope ?? selected;
  const filters = useStore((s) => s.filters);
  const teams = useStore((s) => s.teams);
  const stateSince = useStore((s) => s.stateSince);
  const now = useNow(1000);
  const reduced = usePrefersReducedMotion();
  const { theme } = useTheme();

  const snap = useMemo(
    () => ({ tasks, lastActor, workflows, queueWorkflow, filters, teams, stateSince }),
    [tasks, lastActor, workflows, queueWorkflow, filters, teams, stateSince],
  );
  const { columns, lanes } = useMemo(() => buildLanes(snap), [snap]);

  const board = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const prev = useRef(new Map<string, Pos>());
  const cells = useRef(new Map<string, string>());
  const restore = useRef<{ key: string; link?: string } | null>(null);
  const setRef = (key: string, el: HTMLElement | null) => {
    if (el) els.current.set(key, el);
    else {
      // Capture focus before React detaches a chip from its old cell.
      const active = document.activeElement;
      if (active instanceof HTMLElement && els.current.get(key)?.contains(active)) {
        restore.current = { key, link: active.dataset.link };
      }
      els.current.delete(key);
    }
  };

  useLayoutEffect(() => {
    const target = restore.current;
    restore.current = null;
    if (!target || document.activeElement !== document.body) return;
    const chip = els.current.get(target.key);
    const link = target.link && chip?.querySelector<HTMLElement>(`a[data-link="${target.link}"]`);
    (link || chip)?.focus();
  });

  // Scroll hint: more columns lie to the right while content overflows and we are not at the end.
  const empty = lanes.length === 0;
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const root = board.current;
    if (!root) return;
    const update = () =>
      setMore(
        root.scrollWidth > root.clientWidth &&
          root.scrollLeft + root.clientWidth < root.scrollWidth - 1,
      );
    update();
    root.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    ro?.observe(root);
    const grid = root.firstElementChild;
    if (grid) ro?.observe(grid);
    return () => {
      root.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      ro?.disconnect();
    };
  }, [empty, columns.length]);

  // FLIP: measure every chip after layout, then play the old-to-new offset as a transform.
  useLayoutEffect(() => {
    const root = board.current;
    if (!root) return;
    const origin = root.getBoundingClientRect();
    const next = new Map<string, Pos>();
    const nextCells = new Map<string, string>();
    for (const [key, el] of els.current) {
      const r = el.getBoundingClientRect();
      // Remove any in-flight glide transform so we record the settled layout position.
      const { x: tx, y: ty } = currentTranslate(el);
      // Relative to the scrolled content, so scrolling the board is not a move.
      const pos = {
        x: r.left - tx - origin.left + root.scrollLeft,
        y: r.top - ty - origin.top + root.scrollTop,
      };
      next.set(key, pos);
      // A chip only moves when its lane or column cell changes, not on every re-render.
      const cell = el.parentElement?.dataset.testid ?? '';
      nextCells.set(key, cell);
      const before = prev.current.get(key);
      if (!before || cells.current.get(key) === cell) continue;
      if (reduced || typeof el.animate !== 'function') continue;
      const dx = before.x - pos.x;
      const dy = before.y - pos.y;
      if (dx === 0 && dy === 0) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], {
        duration: FLIP_MS,
        easing: 'ease-out',
      });
    }
    prev.current = next;
    cells.current = nextCells;
  });

  if (empty) {
    return (
      <div data-testid="lanes" className="lanes">
        <p className="lanes-empty">No tasks to show.</p>
      </div>
    );
  }

  const template = { gridTemplateColumns: `160px repeat(${columns.length}, minmax(130px, 1fr))` };
  return (
    <div className="lanes-wrap">
      <div ref={board} data-testid="lanes" className="lanes">
        <div className="lanes-grid">
          <div className="lanes-row lanes-head" style={template}>
            <div />
            {columns.map((c) => (
              <div
                key={c}
                className="lanes-col"
                data-testid={`lanes-col-${c}`}
                style={{ color: stateColour(c, theme) }}
              >
                {c}
              </div>
            ))}
          </div>
          {lanes.map((lane) => (
            <div
              key={lane.id}
              className="lanes-row lane"
              data-testid={`lane-${lane.id}`}
              style={template}
            >
              <div className="lane-head">
                {lane.id === UNASSIGNED ? null : <Avatar subject={lane.id} />}
                <span className="lane-name">{lane.id}</span>
                <span className="lane-wip" title="Work in progress">
                  {lane.wip}
                </span>
              </div>
              {columns.map((c) => (
                <div key={c} className="lane-cell" data-testid={`lane-${lane.id}-${c}`}>
                  {lane.tasks
                    .filter((t) => t.state === c)
                    .map((t) => (
                      <LaneChip
                        key={`${t.repo}/${t.id}`}
                        task={t}
                        snap={snap}
                        now={now}
                        setRef={setRef}
                      />
                    ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      {more ? (
        <div className="lanes-scroll-hint" data-testid="lanes-scroll-hint">
          More columns &rarr;
        </div>
      ) : null}
    </div>
  );
}
