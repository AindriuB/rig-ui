// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../../api/client';
import { taskCostFixture } from '../../api/fixtures';
import type { CostLine, CostSum, TaskCost as Answer } from '../../api/types';
import { TaskCost } from './TaskCost';

const priced = taskCostFixture.lines[0]!;
const unpriced: CostLine = {
  ...priced,
  agent: null,
  agentType: null,
  model: 'gpt-x',
  cost: null,
  unpriced: 'unknown_model',
  pricesFrom: null,
};

const answer = (total: Partial<CostSum> = {}, rest: Partial<Answer> = {}): Answer => ({
  ...taskCostFixture,
  total: { ...taskCostFixture.total, ...total },
  ...rest,
});

const spy = () => vi.spyOn(api, 'getTaskCost');
let read: ReturnType<typeof spy>;
beforeEach(() => {
  read = spy();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const flush = () => act(async () => {});
const view = (id = 't-1', ingestedAt = 'one') => (
  <TaskCost repo="rig" id={id} ingestedAt={ingestedAt} />
);
async function show(a: Answer) {
  read.mockResolvedValue(a);
  const r = render(view());
  await flush();
  return r;
}
const httpError = (status: number) => new ApiError(status, 'X', 'x');
function deferred() {
  let resolve!: (a: Answer) => void;
  const promise = new Promise<Answer>((r) => (resolve = r));
  return { promise, resolve };
}

describe('cost line', () => {
  it.each<[string, Answer, string]>([
    ['one amount', answer(), '$2.77 at API prices, agents only'],
    [
      'a range',
      answer({ cost: { low: 400000, high: 2000000 } }),
      '$0.40 to $2.00 at API prices, agents only',
    ],
    [
      'some models not priced, from the low amount',
      answer({ cost: { low: 2769572, high: 4000000 }, complete: false, unpricedModels: 1 }),
      'at least $2.77, 1 model not priced, at API prices, agents only',
    ],
    [
      'no amount when the priced low is under one cent',
      answer({ cost: { low: 4000, high: 2000000 }, complete: false, unpricedModels: 1 }),
      '1 model not priced',
    ],
    [
      'nothing priced',
      answer({ cost: null, complete: false, unpricedModels: 1 }),
      '1 model not priced',
    ],
    [
      'several models not priced',
      answer({ cost: null, complete: false, unpricedModels: 2 }),
      '2 models not priced',
    ],
    ['no records', answer({ records: 0, cost: null }, { lines: [] }), 'no usage recorded'],
    [
      'a line with no agent',
      answer({}, { lines: [priced, { ...priced, agent: null }] }),
      '$2.77 at API prices',
    ],
  ])('says %s', async (_name, a, text) => {
    await show(a);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each([403, 404])('renders nothing at all on %i', async (status) => {
    read.mockRejectedValue(httpError(status));
    const { container } = render(view());
    await flush();
    expect(read).toHaveBeenCalledWith('t-1', 'rig');
    expect(container).toBeEmptyDOMElement();
  });

  it.each([httpError(503), new TypeError('offline')])(
    'says the cost is unavailable on %s',
    async (error) => {
      read.mockRejectedValue(error);
      render(view());
      await flush();
      expect(screen.getByText('Cost unavailable')).toBeInTheDocument();
    },
  );

  it('says the cost is unavailable on a 200 that is not a cost', async () => {
    await show({ items: [], next: null } as unknown as Answer);
    expect(screen.getByText('Cost unavailable')).toBeInTheDocument();
  });
});

describe('refetching', () => {
  it('reads again only when ingestedAt changes', async () => {
    const { rerender } = await show(answer());
    rerender(view('t-1', 'one'));
    expect(read).toHaveBeenCalledTimes(1);
    read.mockResolvedValue(answer({ cost: { low: 3000000, high: 3000000 } }));
    rerender(view('t-1', 'two'));
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(screen.getByText('$3.00 at API prices, agents only')).toBeInTheDocument();
  });

  it('drops the old cost when a refetch fails, and recovers from a 403', async () => {
    const { rerender, container } = await show(answer());
    read.mockRejectedValue(httpError(500));
    rerender(view('t-1', 'two'));
    await flush();
    expect(screen.getByText('Cost unavailable')).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    read.mockRejectedValue(httpError(403));
    rerender(view('t-1', 'three'));
    await flush();
    expect(container).toBeEmptyDOMElement();
    read.mockResolvedValue(answer());
    rerender(view('t-1', 'four'));
    await flush();
    expect(screen.getByText('$2.77 at API prices, agents only')).toBeInTheDocument();
  });

  it('never shows the previous task’s cost, even when its answer arrives late', async () => {
    const { rerender, container } = await show(answer());
    const late = deferred();
    read.mockReturnValue(late.promise);
    rerender(view('t-1', 'two'));
    const next = deferred();
    read.mockReturnValue(next.promise);
    rerender(view('t-2'));
    expect(container).toBeEmptyDOMElement();
    await act(async () => late.resolve(answer()));
    expect(container).toBeEmptyDOMElement();
    await act(async () => next.resolve(answer({ records: 0, cost: null }, { lines: [] })));
    expect(screen.getByText('no usage recorded')).toBeInTheDocument();
  });

  it('keeps the newer cost when the older read answers last', async () => {
    const older = deferred();
    read.mockReturnValue(older.promise);
    const { rerender } = render(view('t-1', 'one'));
    read.mockResolvedValue(answer({ cost: { low: 3000000, high: 3000000 } }));
    rerender(view('t-1', 'two'));
    await flush();
    await act(async () => older.resolve(answer()));
    expect(screen.getByText('$3.00 at API prices, agents only')).toBeInTheDocument();
  });

  it('forgets a task’s answer on leaving it', async () => {
    const { rerender, container } = await show(answer());
    read.mockReturnValue(new Promise(() => {}));
    rerender(view('t-2'));
    rerender(view('t-1'));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('table by agent', () => {
  const rows = () =>
    within(screen.getByRole('table', { hidden: true }))
      .getAllByRole('row', { hidden: true })
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole('cell', { hidden: true })
          .map((c) => c.textContent),
      );

  it('lists every line, with the agent, else “Main session”, and unpriced ones', async () => {
    await show(
      answer(
        { complete: false, unpricedModels: 1 },
        { lines: [priced, { ...priced, agentType: null, agent: '<b>a9</b>' }, unpriced] },
      ),
    );
    expect(rows()).toEqual([
      ['implementer', 'claude-opus-5', '2,205,071', '$1.92'],
      ['<b>a9</b>', 'claude-opus-5', '2,205,071', '$1.92'],
      ['Main session', 'gpt-x', '2,205,071', 'not priced'],
    ]);
  });

  it('links a price source only when it is an https URL', async () => {
    await show(
      answer(
        {},
        {
          prices: [
            { from: '2026-01-01', source: 'https://example.com/pricing' },
            { from: '2026-02-01', source: 'http://example.com/pricing' },
            { from: '2026-03-01', source: 'javascript:alert(1)' },
            { from: '2026-04-01', source: 'not a url' },
          ],
        },
      ),
    );
    const links = screen.getAllByRole('link', { hidden: true });
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Prices from 2026-01-01', 'https://example.com/pricing'],
    ]);
    for (const from of ['2026-02-01', '2026-03-01', '2026-04-01'])
      expect(screen.getByText('Prices from ' + from)).toBeInTheDocument();
  });
});
