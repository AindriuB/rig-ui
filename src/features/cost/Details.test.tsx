// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import { taskCostFixture, taskDetailFixture } from '../../api/fixtures';
import type { RigEvent } from '../../api/types';
import { emitTransition, resetStore, useStore } from '../../state';
import { Details } from '../queue';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('reads the cost again when the task on the page has a new ingestedAt', async () => {
  resetStore();
  const { repo, id } = taskDetailFixture;
  const key = `${repo}/${id}` as const;
  const getTask = vi
    .spyOn(api, 'getTask')
    .mockResolvedValue({ ...taskDetailFixture, ingestedAt: 'one' });
  vi.spyOn(api, 'getTaskEvents').mockResolvedValue({ items: [], next: null });
  const read = vi.spyOn(api, 'getTaskCost').mockResolvedValue(taskCostFixture);
  render(<Details id={key} onOpen={() => {}} />);
  await act(async () => {});
  expect(read).toHaveBeenCalledTimes(1);

  getTask.mockResolvedValue({ ...taskDetailFixture, ingestedAt: 'two' });
  read.mockResolvedValue({
    ...taskCostFixture,
    total: { ...taskCostFixture.total, cost: { low: 3000000, high: 3000000 } },
  });
  await act(async () =>
    emitTransition({
      key,
      workflow: 'default',
      cursor: 'n',
      eventId: 'e-new',
      seq: 999,
      at: '2026-11-30T12:00:00.000Z',
      developer: 'ada',
      from: 'implementing',
      to: 'reviewed',
    }),
  );
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.getByText('$3.00 at API prices, agents only')).toBeInTheDocument();
});

it('reads the cost again after a live usage event on a task without workflow checks', async () => {
  resetStore();
  const { repo, id } = taskDetailFixture;
  const plain = { ...taskDetailFixture, guidance: undefined, attention: undefined };
  const getTask = vi.spyOn(api, 'getTask').mockResolvedValue({ ...plain, ingestedAt: 'one' });
  vi.spyOn(api, 'getTaskEvents').mockResolvedValue({ items: [], next: null });
  const read = vi.spyOn(api, 'getTaskCost').mockResolvedValue(taskCostFixture);
  render(<Details id={`${repo}/${id}`} onOpen={() => {}} />);
  await act(async () => {});
  expect(getTask).toHaveBeenCalledTimes(1);

  getTask.mockResolvedValue({ ...plain, ingestedAt: 'two' });
  read.mockResolvedValue({
    ...taskCostFixture,
    total: { ...taskCostFixture.total, cost: { low: 3000000, high: 3000000 } },
  });
  const event: RigEvent = {
    v: 1,
    id: 'e-usage',
    seq: 999,
    time: '2026-11-30T12:00:00.000Z',
    actor: 'ada',
    kind: 'usage',
    data: {},
  };
  const item = {
    repo,
    task: id,
    developer: 'ada',
    clone: 'c',
    receivedAt: event.time,
    event,
  };
  await act(async () => useStore.setState({ events: [{ cursor: 'u', item, event }] }));
  expect(getTask).toHaveBeenCalledTimes(2);
  expect(screen.getByText('$3.00 at API prices, agents only')).toBeInTheDocument();
});
