import {
  Handle,
  Position,
  ReactFlow,
  ViewportPortal,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { WorkflowGraph } from '../../api/types';
import { formatDuration, isFixLoop, orderStates } from '../../lib';
import {
  filterTasks,
  since,
  taskOwner,
  transitions$,
  useStore,
  type AppState,
  type TransitionEmit,
} from '../../state';
import {
  developerColour,
  initials,
  stateColour,
  usePrefersReducedMotion,
  useTheme,
} from '../../theme';
import { Avatar } from '../../ui';
import './flow.css';
import {
  edgeGeometry,
  edgeKey,
  layoutGraph,
  MAX_TOKENS,
  NODE_H,
  NODE_W,
  shapeKey,
  strokeWidth,
  TOKEN_MS,
  type Positions,
} from './layout';

const MAX_AVATARS = 5;

interface StateData extends Record<string, unknown> {
  name: string;
  final: boolean;
  count: number;
  total: number;
  waitSeconds: number | null;
  owners: string[];
  selected: boolean;
  colour: string;
}

function StateNode({ data }: NodeProps<Node<StateData>>) {
  const shown = data.owners.slice(0, MAX_AVATARS);
  const more = data.owners.length - shown.length;
  return (
    <div
      className={`flow-node${data.selected ? ' flow-node-selected' : ''}`}
      data-testid={`flow-node-${data.name}`}
      title={`${data.total} total`}
      role="button"
      tabIndex={0}
      style={{ borderColor: data.colour }}
    >
      <Handle id="tl" type="target" position={Position.Left} isConnectable={false} />
      <Handle id="tb" type="target" position={Position.Bottom} isConnectable={false} />
      <Handle id="sr" type="source" position={Position.Right} isConnectable={false} />
      <Handle id="sb" type="source" position={Position.Bottom} isConnectable={false} />
      <div className="flow-node-name" style={{ color: data.colour }}>
        {data.name}
      </div>
      <div className="flow-node-count" data-testid={`flow-count-${data.name}`}>
        {data.count}
      </div>
      {data.waitSeconds !== null && (
        <div className="flow-node-wait" data-testid={`flow-wait-${data.name}`}>
          {formatDuration(data.waitSeconds)}
        </div>
      )}
      <div className="flow-node-owners" data-testid={`flow-owners-${data.name}`}>
        {shown.map((o) => (
          <Avatar key={o} subject={o} />
        ))}
        {more > 0 && <span className="flow-node-more">+{more}</span>}
      </div>
    </div>
  );
}

interface FlowEdgeData extends Record<string, unknown> {
  path: string;
  width: number;
  fixLoop: boolean;
  count: number;
  from: string;
  to: string;
}

function FlowEdge({ id, data }: EdgeProps<Edge<FlowEdgeData>>) {
  if (!data) return null;
  return (
    <path
      id={id}
      className="flow-edge"
      d={data.path}
      fill="none"
      strokeWidth={data.width}
      strokeDasharray={data.fixLoop ? '6 4' : undefined}
      data-testid={`flow-edge-${data.from}-${data.to}`}
      data-count={data.count}
      data-fix-loop={data.fixLoop ? 'true' : 'false'}
    >
      <title>{`${data.count} transitions`}</title>
    </path>
  );
}

const nodeTypes = { state: memo(StateNode) };
const edgeTypes = { flow: FlowEdge };

interface Token {
  id: number;
  from: string;
  to: string;
  developer: string;
}

/**
 * begin="indefinite" + beginElement(): a bare animateMotion resolves begin=0 against the
 * persistent svg's timeline start, so tokens added later would skip their travel.
 */
function TokenMotion({ path }: { path: string }) {
  const ref = useRef<SVGAnimateMotionElement>(null);
  useEffect(() => {
    const el = ref.current as (SVGAnimateMotionElement & { beginElement?: () => void }) | null;
    el?.beginElement?.();
  }, []);
  return (
    <animateMotion ref={ref} begin="indefinite" dur={`${TOKEN_MS}ms`} path={path} fill="freeze" />
  );
}

export function FlowGraph({ graph, now }: { graph: WorkflowGraph; now: Date }) {
  const { theme } = useTheme();
  const reduced = usePrefersReducedMotion();
  const reducedRef = useRef(reduced);
  useEffect(() => {
    reducedRef.current = reduced;
  }, [reduced]);

  const tasks = useStore((s) => s.tasks);
  const stateSince = useStore((s) => s.stateSince);
  const lastActor = useStore((s) => s.lastActor);
  const filters = useStore((s) => s.filters);
  const teams = useStore((s) => s.teams);
  const selection = useStore((s) => s.selection);
  const setSelection = useStore((s) => s.setSelection);

  // ELK runs once per workflow shape.
  const shape = shapeKey(graph);
  const [laid, setLaid] = useState<{ shape: string; positions: Positions } | null>(null);
  const graphRef = useRef(graph);
  useEffect(() => {
    graphRef.current = graph;
  }, [graph]);
  useEffect(() => {
    let live = true;
    layoutGraph(graphRef.current).then(
      (positions) => {
        if (live) setLaid({ shape, positions });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [shape]);
  const positions = laid?.shape === shape ? laid.positions : null;

  // Live transitions and tokens.
  const [liveCounts, setLiveCounts] = useState<{ workflow: string; counts: Map<string, number> }>({
    workflow: graph.name,
    counts: new Map(),
  });
  const [tokens, setTokens] = useState<Token[]>([]);
  const nextToken = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const nodeNames = useMemo(() => new Set(graph.states.map((s) => s.name)), [graph]);
  const edgeKeys = useMemo(() => new Set(graph.edges.map((e) => edgeKey(e.from, e.to))), [graph]);

  useEffect(() => {
    const onTransition = (t: TransitionEmit) => {
      if (t.workflow !== graph.name) return;
      const k = edgeKey(t.from, t.to);
      if (edgeKeys.has(k)) {
        setLiveCounts((cur) => {
          const counts = new Map(cur.workflow === graph.name ? cur.counts : []);
          counts.set(k, (counts.get(k) ?? 0) + 1);
          return { workflow: graph.name, counts };
        });
      }
      if (reducedRef.current) return;
      if (!nodeNames.has(t.from) || !nodeNames.has(t.to)) return;
      const s = useStore.getState();
      const task = s.tasks.get(t.key);
      if (!task || filterTasks([task], s.filters, s.teams).length === 0) return;
      const id = nextToken.current++;
      setTokens((cur) => {
        if (cur.length >= MAX_TOKENS) return cur;
        return [...cur, { id, from: t.from, to: t.to, developer: t.developer }];
      });
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        setTokens((cur) => cur.filter((x) => x.id !== id));
      }, TOKEN_MS);
      timers.current.add(timer);
    };
    const off = transitions$.subscribe(onTransition);
    return () => {
      off();
    };
  }, [graph.name, nodeNames, edgeKeys]);

  useEffect(() => {
    const set = timers.current;
    return () => {
      for (const t of set) clearTimeout(t);
      set.clear();
    };
  }, []);

  const order = useMemo(() => orderStates(graph), [graph]);

  const nodes = useMemo<Node<StateData>[]>(() => {
    if (!positions) return [];
    const snapshot = { tasks, stateSince, lastActor, filters, teams } as AppState;
    const visible = filterTasks(tasks.values(), filters, teams).filter(
      (t) => t.workflow.name === graph.name,
    );
    const byName = new Map(graph.states.map((s) => [s.name, s]));
    return order.map((name) => {
      const st = byName.get(name);
      const here = visible
        .filter((t) => t.state === name)
        .sort((a, b) => Date.parse(since(snapshot, a)) - Date.parse(since(snapshot, b)));
      const final = st?.final ?? false;
      const oldest = here[0];
      const waitSeconds =
        final || !oldest ? null : (now.getTime() - Date.parse(since(snapshot, oldest))) / 1000;
      const owners = [...new Set(here.map((t) => taskOwner(snapshot, `${t.repo}/${t.id}`)))];
      return {
        id: name,
        type: 'state',
        position: positions[name] ?? { x: 0, y: 0 },
        width: NODE_W,
        height: NODE_H,
        handles: [
          {
            id: 'tl',
            type: 'target',
            position: Position.Left,
            x: 0,
            y: NODE_H / 2 - 0.5,
            width: 1,
            height: 1,
          },
          {
            id: 'tb',
            type: 'target',
            position: Position.Bottom,
            x: NODE_W / 2 - 0.5,
            y: NODE_H - 1,
            width: 1,
            height: 1,
          },
          {
            id: 'sr',
            type: 'source',
            position: Position.Right,
            x: NODE_W - 1,
            y: NODE_H / 2 - 0.5,
            width: 1,
            height: 1,
          },
          {
            id: 'sb',
            type: 'source',
            position: Position.Bottom,
            x: NODE_W / 2 - 0.5,
            y: NODE_H - 1,
            width: 1,
            height: 1,
          },
        ],
        draggable: false,
        connectable: false,
        data: {
          name,
          final,
          count: here.length,
          total: st?.count ?? 0,
          waitSeconds,
          owners,
          selected:
            selection.kind === 'state' &&
            selection.workflow === graph.name &&
            selection.state === name,
          colour: stateColour(name, theme),
        },
      };
    });
  }, [
    positions,
    tasks,
    stateSince,
    lastActor,
    filters,
    teams,
    graph,
    order,
    now,
    selection,
    theme,
  ]);

  const live = liveCounts.workflow === graph.name ? liveCounts.counts : null;
  const edges = useMemo<Edge<FlowEdgeData>[]>(() => {
    if (!positions) return [];
    const effective = graph.edges.map((e) => e.count + (live?.get(edgeKey(e.from, e.to)) ?? 0));
    const max = Math.max(0, ...effective);
    return graph.edges.flatMap((e, i) => {
      const a = positions[e.from];
      const b = positions[e.to];
      if (!a || !b) return [];
      const g = edgeGeometry(a, b);
      return [
        {
          id: edgeKey(e.from, e.to),
          type: 'flow',
          source: e.from,
          target: e.to,
          sourceHandle: g.sourceHandle,
          targetHandle: g.targetHandle,
          selectable: false,
          focusable: false,
          data: {
            path: g.path,
            width: strokeWidth(effective[i]!, max),
            fixLoop: isFixLoop(graph, e.from, e.to),
            count: effective[i]!,
            from: e.from,
            to: e.to,
          },
        },
      ];
    });
  }, [positions, graph, live]);

  if (!positions) {
    return (
      <div className="flow-canvas" data-testid="flow-layout-pending">
        Laying out…
      </div>
    );
  }

  const tokenPath = (t: Token): string | null => {
    const a = positions[t.from];
    const b = positions[t.to];
    return a && b ? edgeGeometry(a, b).path : null;
  };

  return (
    <div className="flow-canvas" data-testid="flow-canvas">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        onNodeClick={(_, node) =>
          setSelection({ kind: 'state', workflow: graph.name, state: node.id })
        }
        fitView
        minZoom={0.3}
        maxZoom={1.5}
      >
        <ViewportPortal>
          <svg className="flow-tokens" data-testid="flow-tokens" width={1} height={1}>
            {tokens.map((t) => {
              const d = tokenPath(t);
              if (!d) return null;
              return (
                <g
                  key={t.id}
                  data-testid="flow-token"
                  data-developer={t.developer}
                  data-from={t.from}
                  data-to={t.to}
                >
                  <TokenMotion path={d} />
                  <circle
                    r={11}
                    fill={developerColour(t.developer)}
                    stroke={stateColour(t.to, theme)}
                    strokeWidth={2.5}
                  />
                  <text className="flow-token-initial" textAnchor="middle" dy="0.35em">
                    {initials(t.developer)}
                  </text>
                </g>
              );
            })}
          </svg>
        </ViewportPortal>
      </ReactFlow>
    </div>
  );
}
