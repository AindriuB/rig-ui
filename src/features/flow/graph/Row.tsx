import { formatDuration } from '../../../lib';
import { developerColour, initials, DEVELOPER_INK } from '../../../theme';
import { MAX_AVATARS } from './constants';
import { focusAttr, type Hover, type RowModel, type View } from './model';

export interface RowProps {
  readOnly?: boolean;
  row: RowModel;
  y: number;
  barHeight: number;
  barX: number;
  barR: number;
  spineX: number;
  colour: string;
  selected: boolean;
  view: View;
  pulse: boolean;
  arrived: string | null;
  out: number;
  into: number;
  hasAction: boolean;
  hover: (h: Hover) => Record<string, unknown>;
  onSelect: () => void;
}

export function Row(p: RowProps) {
  const { row, y, barX, barR, spineX, view } = p;
  const BH = p.barHeight;
  const lit = view.row(row.name);
  const shown = row.owners.slice(0, MAX_AVATARS);
  const more = row.owners.length - shown.length;
  const of = view.counts && !view.flying ? view.counts.get(row.name) : undefined;
  return (
    <g
      className="flow-node"
      data-testid={`flow-node-${row.name}`}
      data-focus={focusAttr(view, lit)}
      data-primary={!view.flying && view.primary === row.name ? 'true' : undefined}
      data-selected={p.selected ? 'true' : undefined}
      data-pulse={p.pulse ? 'true' : undefined}
      role={p.readOnly ? undefined : 'button'}
      tabIndex={p.readOnly ? undefined : 0}
      aria-label={
        p.readOnly
          ? `${row.name}, ${row.count} recorded arrivals`
          : `${row.name}, ${row.count} tasks`
      }
      onClick={p.readOnly ? undefined : p.onSelect}
      onKeyDown={(e) => {
        if (p.readOnly) return;
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        p.onSelect();
      }}
      {...p.hover({
        focus: { kind: 'state', state: row.name },
        tip: { kind: 'state', state: row.name },
      })}
    >
      <rect
        className="flow-ring"
        data-testid={`flow-ring-${row.name}`}
        x={barX - 4}
        y={y - BH / 2 - 4}
        width={barR - barX + 8}
        height={BH + 8}
        rx={11}
        style={{ stroke: 'var(--fg)', opacity: p.selected ? 1 : 0 }}
      />
      <rect className="flow-bar" x={barX} y={y - BH / 2} width={barR - barX} height={BH} rx={8} />
      <circle className="flow-dot" cx={spineX} cy={y} r={row.final ? 8 : 7} fill={p.colour} />
      {row.final && (
        <path
          d={`M${spineX - 3.5} ${y} l2.4 2.4 l4.4 -4.8`}
          fill="none"
          stroke="var(--bg)"
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      <foreignObject x={barX + 14} y={y - 10} width={p.out || p.into ? 108 : 144} height={20}>
        <div className="flow-label">
          <span className="flow-name">{row.name}</span>
          {row.start && <span className="flow-meta">start</span>}
          {row.final && <span className="flow-meta">done</span>}
        </div>
      </foreignObject>
      <text className="flow-cnt" data-testid={`flow-count-${row.name}`} x={barX + 168} y={y + 5}>
        {of === undefined ? row.count : of}
        {of !== undefined && <tspan className="flow-of">{` of ${row.all}`}</tspan>}
      </text>
      {!p.readOnly &&
        !row.final &&
        (row.waitSeconds === null ? (
          <text className="flow-wait" x={barX + 236} y={y + 4.5}>
            –
          </text>
        ) : (
          <text
            className={`flow-wait${row.longest ? ' flow-slow' : ''}`}
            data-testid={`flow-wait-${row.name}`}
            x={barX + 236}
            y={y + 4.5}
          >
            {formatDuration(row.waitSeconds)}
          </text>
        ))}
      {row.longest && row.waitSeconds !== null && (
        <g className="flow-slowtag" data-testid="flow-longest">
          <rect
            x={barX + 236 + formatDuration(row.waitSeconds).length * 7.6 + 8}
            y={y - 8}
            width={52}
            height={16}
            rx={8}
          />
          <text x={barX + 236 + formatDuration(row.waitSeconds).length * 7.6 + 16} y={y + 3.8}>
            longest
          </text>
        </g>
      )}
      <g data-testid={`flow-owners-${row.name}`}>
        {shown.map((o, i) => {
          const hi = view.avatars && !view.flying && view.developers.has(o);
          const dim = view.avatars && !view.flying && !view.developers.has(o);
          return (
            <g
              key={o}
              className="flow-avatar"
              data-avatar={o}
              data-ring={hi ? 'true' : undefined}
              data-fade={dim ? 'true' : undefined}
            >
              <circle cx={barX + 382 + i * 19} cy={y} r={9} fill={developerColour(o)} />
              <text className="flow-avt" x={barX + 382 + i * 19} y={y + 3} fill={DEVELOPER_INK}>
                {initials(o)}
              </text>
            </g>
          );
        })}
        {more > 0 && (
          <text className="flow-more" x={barX + 382 + shown.length * 19 - 4} y={y + 4}>
            +{more}
          </text>
        )}
      </g>
      {p.hasAction && !row.final && (
        <text className="flow-action" x={barR - 12} y={y + 4}>
          {(row.action ?? '') + (row.human ? ' · you' : '')}
        </text>
      )}
      {p.out > 0 && (
        <text
          className="flow-delta"
          data-testid={`flow-delta-out-${row.name}`}
          x={barX + 156}
          y={y + 5}
          textAnchor="end"
        >{`−${p.out}`}</text>
      )}
      {p.into > 0 && (
        <text
          className="flow-delta flow-delta-in"
          data-testid={`flow-delta-in-${row.name}`}
          x={barX + 156}
          y={y + 5}
          textAnchor="end"
        >{`+${p.into}`}</text>
      )}
      {p.arrived && (
        <text
          className="flow-arrived"
          data-testid={`flow-arrived-${row.name}`}
          x={barR - 12}
          y={y + 4}
          textAnchor="end"
        >
          {p.arrived}
        </text>
      )}
    </g>
  );
}
