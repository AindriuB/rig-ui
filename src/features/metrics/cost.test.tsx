import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { ApiError, api } from '../../api/client';
import { costMetricsFixture, flowMetricsFixture } from '../../api/fixtures';
import type { CostMetrics } from '../../api/types';
import { resetStore, useStore } from '../../state/store';
import { MetricsPanel } from './index';

const sum = costMetricsFixture.total;
const answer = (over: Partial<CostMetrics> = {}): CostMetrics => ({
  ...costMetricsFixture,
  closedTasks: { total: 12, withoutUsage: 9 },
  ...over,
});
/** An answer whose card line reads `$<dollars>.00 at API prices, agents only`. */
const costing = (dollars: number) =>
  answer({ total: { ...sum, cost: { low: dollars * 1e6, high: dollars * 1e6 } } });

let flow: MockInstance<typeof api.getFlowMetrics>;
let cost: MockInstance<typeof api.getCostMetrics>;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', undefined);
  resetStore();
  flow = vi.spyOn(api, 'getFlowMetrics').mockResolvedValue(flowMetricsFixture);
  cost = vi.spyOn(api, 'getCostMetrics').mockResolvedValue(answer());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const lastCost = () => cost.mock.calls[cost.mock.calls.length - 1]![0]!;
const card = () => screen.findByTestId('card-Cost');
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** Longer than the debounce. */
const pause = () => act(() => new Promise<void>((r) => setTimeout(r, 400)));

describe('cost card', () => {
  it('AC1 shows the total in the words of the task page', async () => {
    render(<MetricsPanel />);
    expect(await card()).toHaveTextContent('$2.77 at API prices, agents only');
  });

  const line = async () => (await card()).querySelector('p')!.textContent;
  const partly = { ...sum, complete: false, unpricedModels: 1 };
  it.each([
    [false, sum, '$2.77 at API prices'],
    [undefined, sum, '$2.77 at API prices'],
    [undefined, partly, 'at least $2.77, 1 model not priced, at API prices'],
  ])('AC1 leaves out "agents only" when agentsOnly is %s', async (agentsOnly, total, words) => {
    cost.mockResolvedValue(answer({ agentsOnly, total }));
    render(<MetricsPanel />);
    expect(await line()).toBe(words);
  });

  it('AC1 asks with the dates, team, repo and developer of the flow metrics', async () => {
    useStore.setState({ filters: { team: 'core', repos: ['a'], developers: ['ann'], states: [] } });
    render(<MetricsPanel />);
    await card();
    const { from, to } = flow.mock.calls[0]![0]!;
    expect(cost.mock.calls[0]![0]).toEqual({
      from,
      to,
      team: 'core',
      repo: 'a',
      developer: 'ann',
      group_by: 'model',
    });

    fireEvent.click(screen.getByRole('button', { name: '7 days' }));
    act(() => useStore.getState().toggleRepo('a'));
    await waitFor(() => expect(lastCost().repo).toBeUndefined());
    expect((Date.parse(lastCost().to!) - Date.parse(lastCost().from!)) / 86_400_000).toBe(7);
  });

  it('AC1 sends no cost request for an invalid window', async () => {
    render(<MetricsPanel />);
    await card();
    cost.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    change('From', '2024-01-01');
    change('To', '2025-06-01');
    await pause();
    expect(cost).not.toHaveBeenCalled();
  });

  it('AC3 counts the closed tasks with no usage, and says nothing with none closed', async () => {
    render(<MetricsPanel />);
    expect(await card()).toHaveTextContent('9 of 12 closed tasks have no usage');
    cost.mockResolvedValue(answer({ closedTasks: { total: 0, withoutUsage: 0 } }));
    change('Bucket', 'day');
    await waitFor(async () => expect(await card()).not.toHaveTextContent('closed task'));
  });
});

describe('cost table', () => {
  const rows = async () =>
    within(await screen.findByTestId('cost-table'))
      .getAllByRole('row')
      .map((r) => Array.from(r.children, (c) => c.textContent));

  it('AC2 lists tokens and cost by model, or "not priced"', async () => {
    cost.mockResolvedValue(
      answer({
        groups: [
          { key: 'claude-opus-5', ...sum },
          { key: 'gpt-x', ...sum, cost: null, complete: false, unpricedModels: 1 },
          { key: '', ...sum },
        ],
      }),
    );
    render(<MetricsPanel />);
    expect(await rows()).toEqual([
      ['Model', 'Tokens', 'Cost'],
      ['claude-opus-5', '2,770,177', '$2.77'],
      ['gpt-x', '2,770,177', 'not priced'],
      ['Not recorded', '2,770,177', '$2.77'],
    ]);
  });

  it('AC2 says "at least" the low amount, or "partly priced", for a partly priced group', async () => {
    const part = (key: string, low: number, high = low) => ({
      key,
      ...sum,
      cost: { low, high },
      complete: false,
      unpricedModels: 1,
    });
    cost.mockResolvedValue(
      answer({
        groups: [
          part('one', 2_770_000),
          part('range', 2_770_000, 5_000_000),
          part('tiny', 9_999, 5_000_000),
          part('cent', 10_000),
          part('zero', 0),
          { key: 'full', ...sum, cost: { low: 9_999, high: 5_000_000 } },
        ],
      }),
    );
    render(<MetricsPanel />);
    expect((await rows()).slice(1).map((r) => r[2])).toEqual([
      'at least $2.77',
      'at least $2.77',
      'partly priced',
      'at least $0.01',
      'at least $0.00',
      'under $0.01 to $5.00',
    ]);
  });

  it('AC2 a chosen grouping is asked for without refetching the flow metrics', async () => {
    render(<MetricsPanel />);
    await card();
    flow.mockClear();
    cost.mockResolvedValue(answer({ groups: [{ key: 'implementer', ...sum }] }));
    change('Cost by', 'agent_type');
    await waitFor(async () =>
      expect((await rows())[1]).toEqual(['implementer', '2,770,177', '$2.77']),
    );
    expect((await rows())[0]![0]).toBe('Agent type');
    expect(lastCost().group_by).toBe('agent_type');
    expect(flow).not.toHaveBeenCalled();
  });

  it('AC2 the old rows keep their heading while a new grouping loads', async () => {
    render(<MetricsPanel />);
    const before = await rows();
    cost.mockReturnValue(new Promise<CostMetrics>(() => {}));
    change('Cost by', 'repo');
    await waitFor(() => expect(lastCost().group_by).toBe('repo'));
    expect(await rows()).toEqual(before);
    expect(before[0]![0]).toBe('Model');
  });

  it('AC2 the page "Group by" is not sent to the cost route', async () => {
    render(<MetricsPanel />);
    await card();
    change('Group by', 'developer');
    change('Bucket', 'week');
    await waitFor(() => expect(cost).toHaveBeenCalledTimes(2));
    expect(lastCost().group_by).toBe('model');
    expect(lastCost()).not.toHaveProperty('bucket');
  });
});

describe('refused and failed', () => {
  for (const status of [403, 404]) {
    it(`AC4 a ${status} leaves no trace of cost until a later success`, async () => {
      cost.mockRejectedValue(new ApiError(status, 'NO', 'nope'));
      render(<MetricsPanel />);
      await screen.findByTestId('throughput');
      await waitFor(() => expect(cost).toHaveBeenCalled());
      expect(screen.queryByTestId('metrics-cost')).toBeNull();
      expect(screen.queryByLabelText('Cost by')).toBeNull();
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByTestId('panel-metrics')).not.toHaveTextContent(/cost|nope/i);

      cost.mockResolvedValue(answer());
      change('Bucket', 'day');
      expect(await card()).toHaveTextContent('$2.77');
    });
  }

  it('AC5 a failed flow request leaves the cost showing', async () => {
    flow.mockRejectedValue(new ApiError(503, 'STORE_UNAVAILABLE', 'timed out'));
    render(<MetricsPanel />);
    expect(await card()).toHaveTextContent('$2.77');
    expect(screen.getByRole('alert')).toHaveTextContent('timed out');
  });

  it('AC5 a failed cost request leaves the flow metrics showing', async () => {
    cost.mockRejectedValue(new ApiError(503, 'STORE_UNAVAILABLE', 'timed out'));
    render(<MetricsPanel />);
    expect(await card()).toHaveTextContent('Cost unavailable');
    expect(screen.getByTestId('throughput')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByTestId('cost-table')).toBeNull();
  });

  it('AC5 an answer of another shape reads as unavailable', async () => {
    cost.mockResolvedValue({} as CostMetrics);
    render(<MetricsPanel />);
    expect(await card()).toHaveTextContent('Cost unavailable');
  });
});

describe('ordering', () => {
  interface Pending {
    resolve: (a: CostMetrics) => void;
    reject: (e: unknown) => void;
  }
  const twoPending = async () => {
    const pending: Pending[] = [];
    cost.mockImplementation(
      () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
    );
    render(<MetricsPanel />);
    await waitFor(() => expect(pending).toHaveLength(1));
    change('Bucket', 'day');
    await waitFor(() => expect(pending).toHaveLength(2));
    return pending;
  };

  it('AC6 a late success never replaces a newer answer', async () => {
    const [first, second] = await twoPending();
    await act(async () => second!.resolve(costing(22)));
    await act(async () => first!.resolve(costing(11)));
    expect(await card()).toHaveTextContent('$22.00');
  });

  for (const status of [403, 500]) {
    it(`AC6 a late ${status} never replaces a newer answer`, async () => {
      const [first, second] = await twoPending();
      await act(async () => second!.resolve(costing(22)));
      await act(async () => first!.reject(new ApiError(status, 'NO', 'nope')));
      expect(await card()).toHaveTextContent('$22.00');
    });
  }

  it('AC6 a late success never brings cost back after a newer refusal', async () => {
    const [first, second] = await twoPending();
    await act(async () => second!.reject(new ApiError(403, 'NO', 'nope')));
    await act(async () => first!.resolve(costing(11)));
    expect(screen.queryByTestId('metrics-cost')).toBeNull();
  });
});
