import { edgeId, type Bus, type BusLayout, type BusTap, type SpineEdge } from '../bus';
import { focusAttr, type Hover, type View } from './model';

export interface EdgeProps {
  layout: BusLayout;
  view: View;
  /** Observed count plus live transitions since load. */
  count: (from: string, to: string, base: number) => number;
  hover: (h: Hover) => Record<string, unknown>;
  prefix: string;
}

type MarkerKind = 'a' | 's' | 'lit' | 'r';
const markerUrl = (prefix: string, kind: MarkerKind) => `url(#${prefix}-${kind})`;

export function Markers({ prefix }: { prefix: string }) {
  const kinds: [MarkerKind, string][] = [
    ['a', 'flow-arrow-a'],
    ['s', 'flow-arrow-s'],
    ['lit', 'flow-arrow-lit'],
    ['r', 'flow-arrow-r'],
  ];
  return (
    <defs>
      {kinds.map(([k, cls]) => (
        <marker
          key={k}
          id={`${prefix}-${k}`}
          viewBox="0 0 10 10"
          refX={8}
          refY={5}
          markerWidth={3.6}
          markerHeight={3.6}
          orient="auto"
          markerUnits="strokeWidth"
        >
          <path d="M0 0 L10 5 L0 10 Z" className={cls} />
        </marker>
      ))}
    </defs>
  );
}

const dash = (rework: boolean) => (rework ? '5 4' : undefined);
const startX = (path: string) => Number(/^M(-?[\d.]+)/.exec(path)?.[1] ?? 0);

function arrowKind(rework: boolean, lit: boolean, view: View, base: MarkerKind): MarkerKind {
  if (rework) return 'r';
  return lit && view.active ? 'lit' : base;
}

const compactCount = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 0 });

function Pill({
  x,
  y,
  count,
  rework,
  compact,
  id,
}: {
  x: number;
  y: number;
  count: number;
  rework: boolean;
  compact: boolean;
  id: string;
}) {
  const label = rework ? `${count} sent back` : String(count);
  const text = compact ? (count < 10000 ? String(count) : compactCount.format(count)) : label;
  const w = text.length * 6.4 + 12;
  return (
    <g className={`flow-pill${rework ? ' flow-rework' : ''}`} data-testid={`flow-buscount-${id}`}>
      {compact && <title>{label}</title>}
      <rect x={x - w / 2} y={y - 8} width={w} height={16} rx={8} />
      <text x={x} y={y + 3.5} textAnchor="middle">
        {text}
      </text>
    </g>
  );
}

export function SpineEdges({ layout, view, count, hover, prefix }: EdgeProps) {
  const y = new Map(layout.rows.map((r) => [r.state, r.y]));
  const twoWay = (e: SpineEdge) => e.offset !== 0;
  return (
    <g>
      {layout.spine.map((e) => {
        const lit = view.edge(e.id);
        const n = count(e.from, e.to, e.count);
        const mid = ((y.get(e.from) ?? 0) + (y.get(e.to) ?? 0)) / 2;
        const two = twoWay(e);
        const arrow = e.dir === 'down' ? '↓' : '↑';
        const by = mid + 4;
        // A two-way pair is one label line, written by its down edge.
        const back = two ? layout.spine.find((o) => o.from === e.to && o.to === e.from) : undefined;
        const nb = back ? count(back.from, back.to, back.count) : 0;
        const labelLit = lit || (back ? view.edge(back.id) : false);
        const h = hover({
          focus: { kind: 'edge', from: e.from, to: e.to },
          tip: { kind: 'edge', from: e.from, to: e.to },
        });
        return (
          <g key={e.id}>
            <path
              className={`flow-ln flow-spine${e.rework ? ' flow-rework' : ''}`}
              data-testid={`flow-edge-${e.from}-${e.to}`}
              data-count={n}
              data-fix-loop={e.rework ? 'true' : 'false'}
              data-focus={focusAttr(view, lit)}
              d={e.path}
              fill="none"
              strokeDasharray={dash(e.rework)}
              markerEnd={markerUrl(prefix, arrowKind(e.rework, lit, view, 's'))}
            />
            <path className="flow-hit" d={e.path} {...h} />
            {(!two || back === undefined || e.dir === 'down') && (
              <g
                className={`flow-lbl${e.rework && !back ? ' flow-rework' : ''}`}
                data-testid={`flow-edge-count-${e.from}-${e.to}`}
                data-focus={focusAttr(view, labelLit)}
              >
                <text x={layout.spineX + 16} y={by}>
                  <tspan className={`flow-num${e.rework && back ? ' flow-rework' : ''}`}>
                    {two ? `${n} ${arrow}` : n}
                  </tspan>
                  {e.gate !== undefined && <tspan dx={8}>{e.gate}</tspan>}
                  {e.rework && !back && <tspan dx={8}>sent back</tspan>}
                  {back && (
                    <tspan className={back.rework ? 'flow-rework' : undefined} dx={8}>
                      <tspan className="flow-num">{`· ${nb} ↑`}</tspan>
                      {back.rework && <tspan dx={8}>sent back</tspan>}
                    </tspan>
                  )}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

const busEdgeIds = (b: Bus) => b.taps.map((t) => edgeId(t.from, b.to));

/** Layer under the gaps: each tap's vertical run, and the bus's arrow and hover target. */
export function BusLines({ layout, view, count, hover, prefix }: EdgeProps) {
  const y = new Map(layout.rows.map((r) => [r.state, r.y]));
  return (
    <g>
      {/* Draw inner lanes first so the background under a returning arrow
          breaks any verticals it crosses, without obscuring its own line. */}
      {[...layout.buses]
        .sort((a, b) => a.lane - b.lane)
        .map((b) => {
          const yd = y.get(b.to) ?? 0;
          const ids = busEdgeIds(b);
          const lit = ids.some((id) => view.edge(id));
          const allRework = b.taps.every((t) => t.rework);
          const h = hover({
            focus: { kind: 'bus', to: b.to, from: b.taps.map((t) => t.from) },
            tip: { kind: 'bus', to: b.to },
          });
          return (
            <g key={b.id}>
              {b.taps.map((t) => {
                const tl = view.edge(edgeId(t.from, b.to));
                return (
                  <path
                    key={t.from}
                    className={`flow-ln${t.rework ? ' flow-rework' : ''}`}
                    data-testid={`flow-link-${t.from}-${b.to}`}
                    data-count={count(t.from, b.to, t.count)}
                    data-focus={focusAttr(view, tl)}
                    d={`M${b.x} ${y.get(t.from) ?? 0} V${yd}`}
                    fill="none"
                    strokeDasharray={dash(t.rework)}
                  />
                );
              })}
              {b.side === 'left' && b.lane > 0 && (
                <path
                  d={b.arrowPath}
                  stroke="var(--bg)"
                  strokeWidth={10}
                  fill="none"
                  pointerEvents="none"
                />
              )}
              <g
                data-testid={`flow-bus-${b.to}`}
                data-side={b.side}
                data-count={b.taps.reduce((n, t) => n + count(t.from, b.to, t.count), 0)}
                data-focus={focusAttr(view, lit)}
              >
                <path
                  className={`flow-ln${allRework ? ' flow-rework' : ''}`}
                  d={b.arrowPath}
                  fill="none"
                  strokeDasharray={dash(allRework)}
                  markerEnd={markerUrl(prefix, arrowKind(allRework, lit, view, 'a'))}
                />
                <path className="flow-hit" d={`M${b.x} ${b.y0} V${b.y1}`} {...h} />
                <path className="flow-hit" d={b.arrowPath} {...h} />
              </g>
            </g>
          );
        })}
    </g>
  );
}

export function Gaps({ layout }: { layout: BusLayout }) {
  return (
    <g>
      {layout.gaps.map((g, i) => (
        <rect
          key={i}
          className="flow-gap"
          data-testid="flow-gap"
          data-bus={g.bus}
          x={g.x - 4}
          y={g.y - 5}
          width={8}
          height={10}
        />
      ))}
    </g>
  );
}

/** Layer over the gaps: taps with their junction dots, and counts while lit. */
export function Taps({ layout, view, count, hover }: EdgeProps) {
  return (
    <g>
      {layout.buses.flatMap((b) =>
        b.taps.map((t: BusTap) => {
          const id = edgeId(t.from, b.to);
          const lit = view.edge(id);
          const n = count(t.from, b.to, t.count);
          const dir = t.y < (layout.rows.find((r) => r.state === b.to)?.y ?? 0) ? 1 : -1;
          return (
            <g key={id}>
              <g
                className={`flow-tapg${t.rework ? ' flow-rework' : ''}`}
                data-testid={`flow-tap-${t.from}-${b.to}`}
                data-focus={focusAttr(view, lit)}
              >
                <path className="flow-ln" d={t.path} fill="none" strokeDasharray={dash(t.rework)} />
                <circle className="flow-jn" data-testid="flow-junction" cx={b.x} cy={t.y} r={3.4} />
              </g>
              <path
                className="flow-hit"
                d={t.path}
                {...hover({
                  focus: { kind: 'edge', from: t.from, to: b.to },
                  tip: { kind: 'edge', from: t.from, to: b.to },
                })}
              />
              {lit && view.active && (
                <Pill
                  compact={b.side === 'left'}
                  x={b.x}
                  y={t.y + dir * 18}
                  count={n}
                  rework={t.rework}
                  id={id}
                />
              )}
            </g>
          );
        }),
      )}
    </g>
  );
}

export function Stubs({ layout, view, count, hover, prefix }: EdgeProps) {
  return (
    <g>
      {layout.stubs.map((s) => {
        const lit = view.stub(s.to);
        const x0 = startX(s.path);
        const yd = layout.rows.find((r) => r.state === s.to)?.y ?? 0;
        const n = count('*', s.to, s.count);
        const h = hover({
          focus: { kind: 'wildcard', to: s.to, from: s.from },
          tip: { kind: 'stub', to: s.to },
        });
        return (
          <g
            key={s.id}
            className="flow-stub"
            data-testid={`flow-stub-${s.to}`}
            data-count={n}
            data-focus={focusAttr(view, lit)}
          >
            <path
              className="flow-ln"
              d={s.path}
              fill="none"
              strokeDasharray="2 3"
              markerEnd={markerUrl(prefix, arrowKind(false, lit, view, 'a'))}
            />
            <text x={x0 + 4} y={yd - 7}>
              from any active state
              {lit && view.active ? ` · ${n}` : ''}
            </text>
            <path className="flow-hit" d={s.path} {...h} />
          </g>
        );
      })}
    </g>
  );
}
