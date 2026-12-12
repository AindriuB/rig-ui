import { workflowLabel, sameWorkflow } from '../../state/workflows';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { WorkflowGraph } from '../../api/types';
import { orderStates, resolveEdge } from '../../lib';
import {
  edgeId as focusEdgeId,
  filterTasks,
  since,
  transitions$,
  selectLit,
  useLit,
  useStore,
  type AppState,
  type TransitionEmit,
} from '../../state';
import { stateColour, usePrefersReducedMotion, useTheme } from '../../theme';
import { BAR_W, busLayout, toBusInput } from './bus';
import { Gaps, BusLines, Markers, SpineEdges, Stubs, Taps } from './graph/Edges';
import { fit } from './graph/fit';
import { Legend } from './graph/Legend';
import { type Flight, type Hover, type RowModel, type TipTarget, type View } from './graph/model';
import { Row } from './graph/Row';
import { Tokens } from './graph/Token';
import { Tooltip } from './graph/Tooltip';
import { ZoomControls } from './graph/ZoomControls';
import { ZOOM_STEP, resolveZoom, zoomReducer } from './graph/zoom';
import { ARRIVED_MS, MAX_TOKENS, PULSE_MS, TOKEN_MS } from './graph/constants';
import './flow.css';

const NONE = { kind: 'none' } as const;

export function FlowGraph({
  graph,
  now,
  trail,
}: {
  graph: WorkflowGraph;
  now: Date;
  trail?: {
    step: string;
    states: Set<string>;
    entries: Map<string, number>;
    edges: Map<string, number>;
  };
}) {
  const currentStep = trail?.step;
  const { theme } = useTheme();
  const reduced = usePrefersReducedMotion();
  const reducedRef = useRef(reduced);
  useEffect(() => {
    reducedRef.current = reduced;
  }, [reduced]);
  const prefix = `flow-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  const tasks = useStore((s) => s.tasks);
  const stateSince = useStore((s) => s.stateSince);
  const lastActor = useStore((s) => s.lastActor);
  const filters = useStore((s) => s.filters);
  const teams = useStore((s) => s.teams);
  const events = useStore((s) => s.events);
  const selection = useStore((s) => s.selection);
  const setSelection = useStore((s) => s.setSelection);
  const setFocus = useStore((s) => s.setFocus);
  const land = useStore((s) => s.land);
  const hoverFocus = useStore((s) => s.focus);
  const litFromFocus = useLit();
  // With no hover focus, the pinned state selection lights the graph as hover would.
  const pinned =
    hoverFocus.kind === 'none' &&
    selection.kind === 'state' &&
    selection.workflow === workflowLabel(graph)
      ? selection.state
      : null;
  const focus = useMemo(
    () => (pinned === null ? hoverFocus : ({ kind: 'state', state: pinned } as const)),
    [hoverFocus, pinned],
  );
  const lit = useMemo(
    () => (pinned === null ? litFromFocus : selectLit({ ...useStore.getState(), focus }, graph)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pinned, litFromFocus, focus, graph, tasks, events, teams],
  );

  const input = useMemo(() => toBusInput(graph), [graph]);
  const baseLayout = useMemo(() => busLayout(input), [input]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [box, setBox] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const legend = legendRef.current?.offsetHeight ?? 0;
      // A canvas with no size yet (or hidden) is unmeasured: 0 keeps the natural layout.
      const width = canvas.clientWidth > 0 ? Math.max(1, canvas.clientWidth - 16) : 0;
      const height = canvas.clientHeight > 0 ? Math.max(1, canvas.clientHeight - 4 - legend) : 0;
      setRoom((cur) => (cur.width === width && cur.height === height ? cur : { width, height }));
      const bw = canvas.clientWidth;
      const bh = canvas.clientHeight;
      setBox((cur) => (cur.width === bw && cur.height === bh ? cur : { width: bw, height: bh }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);
  // The task map has only a state and arrival count. Give spare width to
  // the routes before scaling the whole map down, including the text.
  const routeWidth = baseLayout.width - BAR_W;
  const barWidth =
    currentStep === undefined ? BAR_W : Math.max(224, Math.min(360, room.width - routeWidth));
  const fitted = useMemo(
    () => fit({ ...room, rows: baseLayout.rows.length, layoutWidth: routeWidth + barWidth }),
    [room, baseLayout, routeWidth, barWidth],
  );
  const [zoom, dispatchZoom] = useReducer(zoomReducer, { mode: 'auto' });
  const { rowPitch, barHeight, scale } = resolveZoom(zoom, fitted);
  const shown = useRef({ rowPitch, barHeight, scale });
  const anchor = useRef<{ cx: number; cy: number; sl: number; st: number; from: number } | null>(
    null,
  );
  // Zoom to `next`, keeping the graph point under (cx, cy) (canvas pixels) where it is.
  const zoomTo = useCallback((next: number, cx?: number, cy?: number) => {
    const canvas = canvasRef.current;
    const base = shown.current;
    if (canvas) {
      anchor.current = {
        cx: cx ?? canvas.clientWidth / 2,
        cy: cy ?? canvas.clientHeight / 2,
        sl: canvas.scrollLeft,
        st: canvas.scrollTop,
        from: anchor.current?.from ?? base.scale,
      };
    }
    dispatchZoom({ type: 'set', scale: next, base });
  }, []);
  const [pannable, setPannable] = useState(false);
  useLayoutEffect(() => {
    shown.current = { rowPitch, barHeight, scale };
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = anchor.current;
    anchor.current = null;
    if (a && a.from !== scale) {
      const k = scale / a.from;
      canvas.scrollLeft = (a.sl + a.cx - 8) * k + 8 - a.cx;
      canvas.scrollTop = (a.st + a.cy - 4) * k + 4 - a.cy;
    }
    const over =
      canvas.scrollWidth > canvas.clientWidth + 1 || canvas.scrollHeight > canvas.clientHeight + 1;
    setPannable((cur) => (cur === over ? cur : over));
  }, [rowPitch, barHeight, scale, box, baseLayout, barWidth]);
  const layout = useMemo(
    () => busLayout(input, { rowPitch, barHeight, barWidth }),
    [input, rowPitch, barHeight, barWidth],
  );
  const routeOf = layout.routes;

  // Counts of transitions seen since load, on top of the observed totals.
  const [liveCounts, setLiveCounts] = useState<{ workflow: string; counts: Map<string, number> }>({
    workflow: graph.name,
    counts: new Map(),
  });
  const live = liveCounts.workflow === graph.name ? liveCounts.counts : null;
  const count = useCallback(
    (from: string, to: string, base: number) =>
      trail
        ? (trail.edges.get(focusEdgeId(from, to)) ?? 0)
        : base + (live?.get(focusEdgeId(from, to)) ?? 0),
    [live, trail],
  );

  const [flights, setFlights] = useState<Flight[]>([]);
  const [arrived, setArrived] = useState<Record<string, { id: number; label: string }>>({});
  const [pulse, setPulse] = useState<Record<string, number>>({});
  const nextId = useRef(0);
  const flightCount = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  }, []);

  const nodeNames = useMemo(() => new Set(graph.states.map((s) => s.name)), [graph]);

  useEffect(() => {
    if (currentStep !== undefined) return;
    const arrive = (to: string, task: string, eventId: string) => {
      land(eventId);
      const id = nextId.current++;
      setArrived((cur) => ({ ...cur, [to]: { id, label: `${task} arrived` } }));
      setPulse((cur) => ({ ...cur, [to]: id }));
      later(() => setPulse((cur) => (cur[to] === id ? omit(cur, to) : cur)), PULSE_MS);
      later(() => setArrived((cur) => (cur[to]?.id === id ? omit(cur, to) : cur)), ARRIVED_MS);
    };
    const onTransition = (t: TransitionEmit) => {
      if (t.workflow !== graph.name) return;
      const s = useStore.getState();
      const task = s.tasks.get(t.key);
      if (!task || !sameWorkflow(task.workflow, graph)) return;
      // A transition with no explicit edge is carried by the `*` edge to its target.
      const edge = resolveEdge(graph, t.from, t.to);
      const eid = edge ? focusEdgeId(edge.from, edge.to) : focusEdgeId(t.from, t.to);
      if (edge) {
        setLiveCounts((cur) => {
          const counts = new Map(cur.workflow === graph.name ? cur.counts : []);
          counts.set(eid, (counts.get(eid) ?? 0) + 1);
          return { workflow: graph.name, counts };
        });
      }
      if (!nodeNames.has(t.from) || !nodeNames.has(t.to)) return;
      if (!task || filterTasks([task], s.filters, s.teams).length === 0) return;
      const route = routeOf.get(eid);
      if (reducedRef.current || !route) {
        arrive(t.to, task.id, t.eventId);
        return;
      }
      const id = nextId.current++;
      if (flightCount.current >= MAX_TOKENS) {
        arrive(t.to, task.id, t.eventId);
        return;
      }
      flightCount.current++;
      setFlights((cur) => [
        ...cur,
        { id, from: t.from, to: t.to, developer: t.developer, task: task.id, route, edge: eid },
      ]);
      later(() => {
        flightCount.current--;
        setFlights((cur) => cur.filter((x) => x.id !== id));
        arrive(t.to, task.id, t.eventId);
      }, TOKEN_MS);
    };
    return transitions$.subscribe(onTransition);
  }, [graph, nodeNames, routeOf, land, later, currentStep]);
  useEffect(() => {
    const set = timers.current;
    return () => {
      for (const t of set) clearTimeout(t);
      set.clear();
    };
  }, []);

  const order = useMemo(() => orderStates(graph), [graph]);
  const rows = useMemo<Map<string, RowModel>>(() => {
    if (trail) {
      return new Map(
        graph.states.map((s) => [
          s.name,
          {
            name: s.name,
            final: s.final,
            start: graph.initial === s.name,
            count: trail.entries.get(s.name) ?? 0,
            all: trail.entries.get(s.name) ?? 0,
            waitSeconds: null,
            oldestId: null,
            owners: [],
            longest: false,
          },
        ]),
      );
    }
    const snapshot = { tasks, stateSince, lastActor, filters, teams } as AppState;
    const inWorkflow = [...tasks.values()].filter((t) => sameWorkflow(t.workflow, graph));
    const visible = filterTasks(tasks.values(), filters, teams).filter((t) =>
      sameWorkflow(t.workflow, graph),
    );
    const byName = new Map(graph.states.map((s) => [s.name, s]));
    const meta = new Map(layout.rows.map((r) => [r.state, r]));
    const out = new Map<string, RowModel>();
    let slow: { name: string; wait: number } | null = null;
    for (const name of order) {
      const st = byName.get(name);
      const here = visible
        .filter((t) => t.state === name)
        .sort((a, b) => Date.parse(since(snapshot, a)) - Date.parse(since(snapshot, b)));
      const final = st?.final ?? false;
      const oldest = here[0];
      const waitSeconds =
        final || !oldest ? null : (now.getTime() - Date.parse(since(snapshot, oldest))) / 1000;
      if (waitSeconds !== null && (!slow || waitSeconds > slow.wait)) {
        slow = { name, wait: waitSeconds };
      }
      const m = meta.get(name);
      const row: RowModel = {
        name,
        final,
        start: m?.start ?? false,
        count: here.length,
        all: inWorkflow.filter((t) => t.state === name).length,
        waitSeconds,
        oldestId: final || !oldest ? null : oldest.id,
        owners: [...new Set(here.flatMap((t) => t.developers))],
        longest: false,
      };
      if (m?.action !== undefined) row.action = m.action;
      if (m?.human !== undefined) row.human = m.human;
      out.set(name, row);
    }
    if (slow) out.get(slow.name)!.longest = true;
    return out;
  }, [tasks, stateSince, lastActor, filters, teams, graph, order, layout, now, trail]);

  // While a token flies, only its rows and route stay lit; otherwise the shared focus decides.
  const view = useMemo<View>(() => {
    if (trail) {
      const { states, edges } = trail;
      return {
        active: true,
        row: (s) => states.has(s),
        edge: (id) => edges.has(id),
        stub: (to) => edges.has(focusEdgeId('*', to)),
        counts: null,
        avatars: false,
        developers: new Set<string>(),
        primary: trail.step,
        flying: false,
      };
    }
    if (flights.length > 0) {
      const froms = new Set(flights.map((f) => f.from));
      const tos = new Set(flights.map((f) => f.to));
      const edges = new Set(flights.map((f) => f.edge));
      return {
        active: true,
        row: (s) => froms.has(s) || tos.has(s),
        edge: (id) => edges.has(id),
        stub: (to) => edges.has(focusEdgeId('*', to)),
        counts: null,
        avatars: false,
        developers: new Set(),
        primary: null,
        flying: true,
      };
    }
    const f = focus;
    return {
      active: lit.active,
      row: (s) => lit.states.has(s),
      edge: (id) => lit.edges.has(id),
      stub: (to) => lit.edges.has(focusEdgeId('*', to)) || (f.kind === 'wildcard' && f.to === to),
      counts: lit.counts,
      avatars: lit.avatars,
      developers: lit.developers,
      primary: lit.primary,
      flying: false,
    };
  }, [flights, lit, focus, trail]);

  // ctrl/cmd+wheel (and trackpad pinch) zooms about the cursor; it needs a non-passive listener.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      zoomTo(
        shown.current.scale * Math.exp(-e.deltaY * 0.002),
        e.clientX - r.left,
        e.clientY - r.top,
      );
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomTo]);

  const pan = useRef<{
    x: number;
    y: number;
    sl: number;
    st: number;
    id: number;
    on: boolean;
  } | null>(null);
  const [panning, setPanning] = useState(false);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const c = e.currentTarget;
    if (e.button !== 0 || !pannable || (e.target as Element).closest('.flow-zoom')) return;
    pan.current = {
      x: e.clientX,
      y: e.clientY,
      sl: c.scrollLeft,
      st: c.scrollTop,
      id: e.pointerId,
      on: false,
    };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pan.current;
    if (!p || p.id !== e.pointerId) return;
    if ((e.buttons & 1) === 0) {
      endPan();
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.on) {
      if (Math.hypot(dx, dy) < 4) return;
      p.on = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setPanning(true);
    }
    e.currentTarget.scrollLeft = p.sl - dx;
    e.currentTarget.scrollTop = p.st - dy;
  };
  const endPan = () => {
    pan.current = null;
    setPanning(false);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    const cur = shown.current.scale;
    if (e.key === '+' || e.key === '=') zoomTo(cur * ZOOM_STEP);
    else if (e.key === '-') zoomTo(cur / ZOOM_STEP);
    else if (e.key === '0') zoomTo(1);
    else return;
    e.preventDefault();
  };

  const stageRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ target: TipTarget; x: number; y: number } | null>(null);
  const hover = useCallback(
    (h: Hover) => ({
      onMouseEnter: () => setFocus(h.focus),
      onMouseLeave: () => {
        setFocus(NONE);
        setTip(null);
      },
      onMouseMove: (e: React.MouseEvent) => {
        const box = stageRef.current?.getBoundingClientRect();
        if (!box) return;
        let x = e.clientX - box.left + 14;
        // Flip against the visible canvas, not the stage: a zoomed graph scrolls inside it.
        const visibleRight = canvasRef.current?.getBoundingClientRect().right ?? box.right;
        if (e.clientX + 14 + 290 > visibleRight) x = e.clientX - box.left - 290;
        setTip({ target: h.tip, x: Math.max(0, x), y: e.clientY - box.top + 14 });
      },
      onFocus: () => setFocus(h.focus),
      onBlur: () => setFocus(NONE),
    }),
    [setFocus],
  );

  const outs = new Map<string, number>();
  const ins = new Map<string, number>();
  for (const f of flights) {
    outs.set(f.from, (outs.get(f.from) ?? 0) + 1);
    ins.set(f.to, (ins.get(f.to) ?? 0) + 1);
  }
  const hasAction = currentStep === undefined && layout.rows.some((r) => r.action !== undefined);
  const { barX, barR, spineX } = layout;
  const edgeProps = {
    layout,
    view,
    count,
    hover: currentStep === undefined ? hover : () => ({}),
    prefix,
  };
  const heads: [string, number, 'start' | 'end'][] = [
    ['State', barX + 14, 'start'],
    ['Tasks here', barX + 168, 'start'],
    ['Oldest has waited', barX + 236, 'start'],
    ['Contributors', barX + 372, 'start'],
  ];
  if (currentStep !== undefined) heads.splice(1, 3, ['Arrivals', barX + 168, 'start']);
  if (hasAction) heads.push(['Next step', barR - 12, 'end']);

  return (
    <div
      className="flow-canvas"
      data-testid="flow-canvas"
      data-row-pitch={rowPitch}
      data-bar-height={barHeight}
      data-scale={scale}
      data-zoom={zoom.mode}
      data-pan={panning ? 'active' : pannable ? 'ready' : undefined}
      tabIndex={0}
      aria-label="Workflow graph"
      ref={canvasRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      onKeyDown={onKeyDown}
    >
      <ZoomControls
        scale={scale}
        right={box.width - 8}
        top={8}
        onFit={() => dispatchZoom({ type: 'fit' })}
        onOut={() => zoomTo(scale / ZOOM_STEP)}
        onIn={() => zoomTo(scale * ZOOM_STEP)}
        onReset={() => zoomTo(1)}
      />
      <div className="flow-stage" ref={stageRef}>
        <svg
          className="flow-svg"
          width={layout.width * scale}
          height={layout.height * scale}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="img"
          aria-label="Workflow states and transitions"
        >
          <Markers prefix={prefix} />
          {heads.map(([t, x, anchor]) => (
            <text key={t} className="flow-colhead" x={x} y={16} textAnchor={anchor}>
              {t}
            </text>
          ))}
          <SpineEdges {...edgeProps} />
          <BusLines {...edgeProps} />
          <Gaps layout={layout} />
          <Taps {...edgeProps} />
          <Stubs {...edgeProps} />
          {layout.rows.map((r) => {
            const row = rows.get(r.state);
            if (!row) return null;
            return (
              <Row
                key={r.state}
                row={row}
                y={r.y}
                barHeight={barHeight}
                barX={barX}
                barR={barR}
                spineX={spineX}
                colour={stateColour(r.state, theme)}
                selected={
                  currentStep !== undefined
                    ? currentStep === r.state
                    : selection.kind === 'state' &&
                      selection.workflow === workflowLabel(graph) &&
                      selection.state === r.state
                }
                view={view}
                pulse={pulse[r.state] !== undefined}
                arrived={arrived[r.state]?.label ?? null}
                out={outs.get(r.state) ?? 0}
                into={ins.get(r.state) ?? 0}
                hasAction={hasAction}
                readOnly={currentStep !== undefined}
                hover={edgeProps.hover}
                onSelect={() =>
                  setSelection({ kind: 'state', workflow: workflowLabel(graph), state: r.state })
                }
              />
            );
          })}
          <Tokens flights={flights} theme={theme} barR={barR} />
        </svg>
        {tip && flights.length === 0 && (
          <Tooltip target={tip.target} x={tip.x} y={tip.y} data={{ rows, layout, count, events }} />
        )}
      </div>
      <Legend ref={legendRef} />
    </div>
  );
}

function omit<T>(o: Record<string, T>, k: string): Record<string, T> {
  return Object.fromEntries(Object.entries(o).filter(([key]) => key !== k));
}
