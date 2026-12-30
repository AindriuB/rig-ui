import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { ApiError, api } from '../../api/client';
import { costMetricsFixture } from '../../api/fixtures';
import type { FlowMetrics, FlowStats } from '../../api/types';
import { resetStore, useStore } from '../../state/store';
import { MetricsPanel } from './index';
import { customWindow, mapFilters } from './query';

const stats = (count: number, p50: number | null, p85: number | null): FlowStats => ({
  count,
  p50,
  p85,
  p95: p85,
  mean: p50,
});
const metrics = (over: Partial<FlowMetrics> = {}): FlowMetrics => ({
  window: { from: '2026-01-01T00:00:00Z', to: '2026-01-31T00:00:00Z' },
  total: {
    throughput: 7,
    cycleTime: stats(7, 3600, 7200),
    leadTime: stats(7, 86400, 172800),
    timeInState: {},
  },
  ...over,
});

let spy: MockInstance<typeof api.getFlowMetrics>;
beforeEach(() => {
  // Without ResizeObserver Recharts keeps initialDimension, so it draws under jsdom.
  vi.stubGlobal('ResizeObserver', undefined);
  resetStore();
  spy = vi.spyOn(api, 'getFlowMetrics').mockResolvedValue(metrics());
  vi.spyOn(api, 'getCostMetrics').mockResolvedValue(costMetricsFixture);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const lastCall = () => spy.mock.calls[spy.mock.calls.length - 1]![0]!;
const settle = () => waitFor(() => expect(spy).toHaveBeenCalled());

describe('request', () => {
  it('AC1 default is a 30 day RFC 3339 Z window with no group_by or bucket', async () => {
    render(<MetricsPanel />);
    await settle();
    const q = lastCall();
    expect(q.from).toMatch(/Z$/);
    expect(q.to).toMatch(/Z$/);
    const days = (Date.parse(q.to!) - Date.parse(q.from!)) / 86_400_000;
    expect(days).toBeCloseTo(30, 5);
    expect(q.group_by).toBeUndefined();
    expect(q.bucket).toBeUndefined();
  });

  it('AC2 group by repo and bucket week are sent', async () => {
    render(<MetricsPanel />);
    await settle();
    fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'repo' } });
    fireEvent.change(screen.getByLabelText('Bucket'), { target: { value: 'week' } });
    await waitFor(() => expect(lastCall()).toMatchObject({ group_by: 'repo', bucket: 'week' }));
  });

  it('AC2 a custom window over 366 days is refused before any request', async () => {
    render(<MetricsPanel />);
    await settle();
    spy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2024-01-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2025-06-01' } });
    expect(screen.getByRole('alert')).toHaveTextContent('at most 366 days');
    await new Promise((r) => setTimeout(r, 400));
    expect(spy).not.toHaveBeenCalled();
  });

  it('a valid custom window is sent', async () => {
    render(<MetricsPanel />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-02-01' } });
    await waitFor(() =>
      expect(lastCall()).toMatchObject({
        from: '2026-01-01T00:00:00.000Z',
        to: '2026-02-02T00:00:00.000Z',
      }),
    );
  });

  it('a preset sets the window', async () => {
    render(<MetricsPanel />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '7 days' }));
    await waitFor(() => {
      const q = lastCall();
      expect((Date.parse(q.to!) - Date.parse(q.from!)) / 86_400_000).toBeCloseTo(7, 5);
    });
  });

  it('AC3 customWindow accepts 366 days inclusive', () => {
    expect(customWindow('2024-01-01', '2024-12-31')).toHaveProperty('from');
    expect(customWindow('2024-01-01', '2025-01-01')).toHaveProperty('error');
  });
});

describe('inclusive window', () => {
  const pick = (f: string, t: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: f } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: t } });
  };

  it('AC1 To is the day after the chosen date', async () => {
    render(<MetricsPanel />);
    await settle();
    pick('2026-11-01', '2026-11-30');
    await waitFor(() =>
      expect(lastCall()).toMatchObject({
        from: '2026-11-01T00:00:00.000Z',
        to: '2026-12-01T00:00:00.000Z',
      }),
    );
  });

  it('AC2 one-day window works; To before From is refused', async () => {
    render(<MetricsPanel />);
    await settle();
    pick('2026-11-30', '2026-11-30');
    await waitFor(() =>
      expect(lastCall()).toMatchObject({
        from: '2026-11-30T00:00:00.000Z',
        to: '2026-12-01T00:00:00.000Z',
      }),
    );
    spy.mockClear();
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-29' } });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The end date must not be before the start',
    );
    await new Promise((r) => setTimeout(r, 400));
    expect(spy).not.toHaveBeenCalled();
  });

  it('AC3 an over-long inclusive window sends no request', async () => {
    render(<MetricsPanel />);
    await settle();
    spy.mockClear();
    pick('2024-01-01', '2025-01-01');
    expect(screen.getByRole('alert')).toHaveTextContent('at most 366 days');
    await new Promise((r) => setTimeout(r, 400));
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('rolling window', () => {
  afterEach(() => vi.useRealTimers());

  it('AC4 a stored preset rolls to the mount time with one request', async () => {
    const now = new Date('2026-11-30T12:00:00.000Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    const stale = new Date(now.getTime() - 2 * 3_600_000);
    useStore.setState({
      metricsQuery: {
        from: new Date(stale.getTime() - 30 * 86_400_000).toISOString(),
        to: stale.toISOString(),
        preset: 30,
        groupBy: 'repo',
      },
    });
    render(<MetricsPanel />);
    await settle();
    await new Promise((r) => setTimeout(r, 400));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(lastCall()).toMatchObject({
      to: now.toISOString(),
      from: new Date(now.getTime() - 30 * 86_400_000).toISOString(),
      group_by: 'repo',
    });
  });

  it('AC5 a custom window survives unmount and remount', async () => {
    const first = render(<MetricsPanel />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-01-10' } });
    await waitFor(() => expect(lastCall().to).toBe('2026-01-11T00:00:00.000Z'));
    first.unmount();
    spy.mockClear();
    render(<MetricsPanel />);
    await settle();
    expect(lastCall()).toMatchObject({
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-11T00:00:00.000Z',
    });
    expect(screen.getByRole('button', { name: 'Custom' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('AC6 Custom shows the window in force', async () => {
    render(<MetricsPanel />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '7 days' }));
    const q = useStore.getState().metricsQuery;
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    expect(screen.getByLabelText('From')).toHaveValue(q.from.slice(0, 10));
    expect(screen.getByLabelText('To')).toHaveValue(
      new Date(Date.parse(q.to) - 1).toISOString().slice(0, 10),
    );
  });
});

describe('filters', () => {
  it('AC3 team, one repo and one developer are sent', async () => {
    useStore.setState({ filters: { team: 'core', repos: ['a'], developers: ['ann'], states: [] } });
    render(<MetricsPanel />);
    await settle();
    expect(lastCall()).toMatchObject({ team: 'core', repo: 'a', developer: 'ann' });
    expect(screen.queryByTestId('filter-note')).toBeNull();
  });

  it('AC3 two repos are not sent and a note shows', async () => {
    useStore.setState({ filters: { repos: ['a', 'b'], developers: ['ann'], states: [] } });
    render(<MetricsPanel />);
    await settle();
    expect(lastCall().repo).toBeUndefined();
    expect(lastCall().developer).toBe('ann');
    expect(screen.getByTestId('filter-note')).toHaveTextContent(
      'Metrics filter by one repo and one developer at a time; showing all',
    );
  });

  it('mapFilters ignores two developers', () => {
    const m = mapFilters({ repos: [], developers: ['a', 'b'], states: [] });
    expect(m).toMatchObject({ developer: undefined, note: true });
  });

  it('refetches when a filter changes', async () => {
    render(<MetricsPanel />);
    await settle();
    act(() => useStore.getState().toggleRepo('a'));
    await waitFor(() => expect(lastCall().repo).toBe('a'));
  });
});

describe('render', () => {
  it('AC4 cards use formatDuration and show a dash for count 0', async () => {
    spy.mockResolvedValue(
      metrics({
        total: {
          throughput: 0,
          cycleTime: stats(0, null, null),
          leadTime: stats(7, 86400, 172800),
          timeInState: {},
        },
      }),
    );
    render(<MetricsPanel />);
    const cycle = await screen.findByTestId('card-Cycle time');
    expect(cycle).toHaveTextContent('—');
    expect(cycle).not.toHaveTextContent('0s');
    const lead = screen.getByTestId('card-Lead time');
    expect(lead).toHaveTextContent('1d 0h');
    expect(lead).toHaveTextContent('2d 0h');
  });

  it('AC5 one throughput bar per bucket and one state bar per state key', async () => {
    const cs = stats(1, 1, 1);
    spy.mockResolvedValue(
      metrics({
        total: {
          throughput: 6,
          cycleTime: cs,
          leadTime: cs,
          timeInState: {
            planned: { p50: 100, total: 200 },
            implementing: { p50: 4000, total: 9000 },
            merged: { p50: 10, total: 10 },
            stopped: { p50: 50, total: 50 },
          },
        },
        buckets: [1, 2, 3, 4].map((i) => ({
          start: `2026-01-0${i}T00:00:00Z`,
          end: `2026-01-0${i + 1}T00:00:00Z`,
          throughput: i,
          cycleTime: cs,
          leadTime: cs,
        })),
      }),
    );
    render(<MetricsPanel />);
    const tp = await screen.findByTestId('throughput-chart');
    const st = screen.getByTestId('state-chart');
    await waitFor(() => {
      expect(tp.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(4);
      expect(st.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(3);
    });
    expect(screen.getByTestId('stopped')).toBeInTheDocument();
  });

  it('shows a groups table when grouped', async () => {
    const cs = stats(1, 60, 60);
    spy.mockResolvedValue(
      metrics({
        groups: [{ key: 'repo-a', throughput: 3, cycleTime: cs, leadTime: cs, timeInState: {} }],
      }),
    );
    render(<MetricsPanel />);
    const t = await screen.findByTestId('groups-table');
    expect(within(t).getByText('repo-a')).toBeInTheDocument();
  });

  it('shows the problem detail', async () => {
    spy.mockRejectedValue(new ApiError(400, 'INVALID_PARAMETER', 'window too long'));
    render(<MetricsPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('window too long');
  });
});

describe('ordering', () => {
  it('AC6 of two overlapping requests only the later response renders', async () => {
    const resolvers: ((m: FlowMetrics) => void)[] = [];
    spy.mockImplementation(() => new Promise<FlowMetrics>((r) => resolvers.push(r)));
    render(<MetricsPanel />);
    await waitFor(() => expect(resolvers).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('Bucket'), { target: { value: 'day' } });
    await waitFor(() => expect(resolvers).toHaveLength(2));
    const mk = (n: number) => metrics({ total: { ...metrics().total, throughput: n } });
    await act(async () => resolvers[1]!(mk(22)));
    expect(await screen.findByTestId('throughput')).toHaveTextContent('22');
    await act(async () => resolvers[0]!(mk(11)));
    expect(screen.getByTestId('throughput')).toHaveTextContent('22');
  });
});
