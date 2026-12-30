import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ApiError, api } from '../../api/client';
import type { FlowGroup, FlowMetrics, FlowStats } from '../../api/types';
import { formatDuration } from '../../lib/format';
import { useStore } from '../../state/store';
import { stateColour, useTheme } from '../../theme';
import { MetricsCost } from './Cost';
import './metrics.css';
import {
  DEBOUNCE_MS,
  FILTER_NOTE,
  customWindow,
  mapFilters,
  presetWindow,
  toFlowQuery,
} from './query';

const PRESETS = [7, 30, 90] as const;
const DASH = '—';

const TOOLTIP_PROPS = {
  contentStyle: {
    backgroundColor: 'var(--rig-surface)',
    border: '1px solid var(--rig-border)',
    color: 'var(--rig-text)',
  },
  labelStyle: { color: 'var(--rig-text)' },
  itemStyle: { color: 'var(--rig-text)' },
  cursor: { fill: 'var(--rig-border)', fillOpacity: 0.25 },
};

const dur = (s: number | null | undefined) => (s == null ? DASH : formatDuration(s));
const stat = (s: FlowStats, k: 'p50' | 'p85') => (s.count === 0 ? DASH : dur(s[k]));

function Card({ title, stats }: { title: string; stats: FlowStats }) {
  return (
    <div className="metrics-card" data-testid={`card-${title}`}>
      <h3>{title}</h3>
      <dl>
        <div>
          <dt>p50</dt>
          <dd>{stat(stats, 'p50')}</dd>
        </div>
        <div>
          <dt>p85</dt>
          <dd>{stat(stats, 'p85')}</dd>
        </div>
      </dl>
    </div>
  );
}

function ThroughputChart({ buckets }: { buckets: NonNullable<FlowMetrics['buckets']> }) {
  const data = buckets.map((b) => ({ name: b.start.slice(0, 10), throughput: b.throughput }));
  return (
    <div className="metrics-chart" data-testid="throughput-chart">
      <h3>Throughput per bucket</h3>
      <ResponsiveContainer width="100%" height={180} initialDimension={{ width: 600, height: 180 }}>
        <BarChart data={data}>
          <XAxis dataKey="name" stroke="var(--rig-text-muted)" fontSize={10} />
          <YAxis allowDecimals={false} stroke="var(--rig-text-muted)" fontSize={10} />
          <Tooltip {...TOOLTIP_PROPS} />
          <Bar dataKey="throughput" fill="var(--rig-accent)" isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function TimeInStateChart({ data: tis }: { data: FlowMetrics['total']['timeInState'] }) {
  const { theme } = useTheme();
  const keys = Object.keys(tis);
  const states = keys.filter((k) => k !== 'stopped');
  if (keys.length === 0) return null;
  const data = states.map((k) => ({ name: k, p50: tis[k]!.p50 }));
  const stopped = tis['stopped'];
  return (
    <div className="metrics-chart" data-testid="state-chart">
      <h3>Time in state (p50)</h3>
      <ResponsiveContainer
        width="100%"
        height={Math.max(60, data.length * 28 + 30)}
        initialDimension={{ width: 600, height: Math.max(60, data.length * 28 + 30) }}
      >
        <BarChart data={data} layout="vertical">
          <XAxis
            type="number"
            tickFormatter={(v: number) => formatDuration(v)}
            stroke="var(--rig-text-muted)"
            fontSize={10}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={110}
            stroke="var(--rig-text-muted)"
            fontSize={10}
          />
          <Tooltip {...TOOLTIP_PROPS} formatter={(v) => formatDuration(Number(v))} />
          <Bar dataKey="p50" isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.name} fill={stateColour(d.name, theme)} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      {stopped && <p data-testid="stopped">Stopped: p50 {formatDuration(stopped.p50)}</p>}
    </div>
  );
}

function GroupsTable({ groups }: { groups: FlowGroup[] }) {
  return (
    <table data-testid="groups-table">
      <thead>
        <tr>
          <th>Key</th>
          <th>Throughput</th>
          <th>Cycle p50</th>
          <th>Lead p50</th>
        </tr>
      </thead>
      <tbody>
        {groups.map((g) => (
          <tr key={g.key}>
            <td>{g.key}</td>
            <td>{g.throughput}</td>
            <td>{stat(g.cycleTime, 'p50')}</td>
            <td>{stat(g.leadTime, 'p50')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const dateOf = (iso: string) => iso.slice(0, 10);
/** The last UTC day inside the half-open window ending at `iso`. */
const lastDayOf = (iso: string) => new Date(Date.parse(iso) - 1).toISOString().slice(0, 10);

export function MetricsPanel() {
  const query = useStore((s) => s.metricsQuery);
  const setQuery = useStore((s) => s.setMetricsQuery);
  const filters = useStore((s) => s.filters);
  const [custom, setCustom] = useState(query.preset === undefined);
  const [fromDate, setFromDate] = useState(() => dateOf(query.from));
  const [toDate, setToDate] = useState(() => lastDayOf(query.to));
  const [windowError, setWindowError] = useState<string | null>(null);
  const [data, setData] = useState<FlowMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mapped = mapFilters(filters);
  const flowQuery = useMemo(
    () => toFlowQuery(query, mapped),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, mapped.team, mapped.repo, mapped.developer],
  );

  // A preset window ends when the panel mounts, not when the app loaded.
  useEffect(() => {
    const q = useStore.getState().metricsQuery;
    if (q.preset !== undefined) setQuery({ ...q, ...presetWindow(q.preset) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      api
        .getFlowMetrics(flowQuery)
        .then((m) => {
          if (!current) return;
          setData(m);
          setError(null);
        })
        .catch((e: unknown) => {
          if (!current) return;
          setData(null);
          setError(e instanceof ApiError ? e.detail : e instanceof Error ? e.message : String(e));
        });
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [flowQuery]);

  const activePreset = custom ? null : (query.preset ?? null);

  const applyCustom = (f: string, t: string) => {
    const w = customWindow(f, t);
    if ('error' in w) {
      setWindowError(w.error);
      return;
    }
    setWindowError(null);
    setQuery({ ...query, ...w, preset: undefined });
  };

  return (
    <div className="metrics" data-testid="panel-metrics">
      <div className="metrics-controls">
        <div className="metrics-presets" role="group" aria-label="Window">
          Window
          <div>
            {PRESETS.map((d) => (
              <button
                key={d}
                type="button"
                className="ui-btn metrics-preset"
                aria-pressed={activePreset === d}
                onClick={() => {
                  setCustom(false);
                  setWindowError(null);
                  setQuery({ ...query, ...presetWindow(d), preset: d });
                }}
              >
                {d} days
              </button>
            ))}
            <button
              type="button"
              className="ui-btn metrics-preset"
              aria-pressed={custom}
              onClick={() => {
                setFromDate(dateOf(query.from));
                setToDate(lastDayOf(query.to));
                setCustom(true);
              }}
            >
              Custom
            </button>
          </div>
        </div>
        {custom && (
          <>
            <label>
              From
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  applyCustom(e.target.value, toDate);
                }}
              />
            </label>
            <label>
              To
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  applyCustom(fromDate, e.target.value);
                }}
              />
            </label>
          </>
        )}
        <label>
          Group by
          <select
            value={query.groupBy ?? ''}
            onChange={(e) => setQuery({ ...query, groupBy: e.target.value || undefined })}
          >
            <option value="">None</option>
            <option value="team">Team</option>
            <option value="repo">Repo</option>
            <option value="developer">Developer</option>
          </select>
        </label>
        <label>
          Bucket
          <select
            value={query.bucket ?? ''}
            onChange={(e) => setQuery({ ...query, bucket: e.target.value || undefined })}
          >
            <option value="">None</option>
            <option value="day">Day</option>
            <option value="week">Week</option>
          </select>
        </label>
      </div>
      {windowError && (
        <p className="metrics-error" role="alert">
          {windowError}
        </p>
      )}
      {mapped.note && (
        <p className="metrics-note" data-testid="filter-note">
          {FILTER_NOTE}
        </p>
      )}
      {error && (
        <p className="metrics-error" role="alert">
          {error}
        </p>
      )}
      {data && (
        <>
          <div className="metrics-cards">
            <Card title="Cycle time" stats={data.total.cycleTime} />
            <Card title="Lead time" stats={data.total.leadTime} />
            <div className="metrics-card" data-testid="card-Throughput">
              <h3>Throughput</h3>
              <dl>
                <div>
                  <dd data-testid="throughput">{data.total.throughput}</dd>
                </div>
              </dl>
            </div>
          </div>
          {data.buckets && data.buckets.length > 0 && <ThroughputChart buckets={data.buckets} />}
          <TimeInStateChart data={data.total.timeInState} />
          {data.groups && data.groups.length > 0 && <GroupsTable groups={data.groups} />}
        </>
      )}
      <MetricsCost query={flowQuery} />
    </div>
  );
}
