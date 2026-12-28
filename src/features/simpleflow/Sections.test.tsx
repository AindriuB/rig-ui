import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { api } from '../../api/client';
import { flowFixture } from '../../api/fixtures/flow';
import type { FlowPerson, FlowReason, FlowSnapshot, TaskSummary } from '../../api/types';
import { FlowPage } from './FlowPage';
import { Sections } from './Sections';
import { parseFilters } from './url';
import type { Flow } from './useFlow';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const task = (id: string, title = id): TaskSummary => ({
  ...flowFixture.yours[0]!,
  id,
  title,
});
const reason = (key: string, text: string, count = 1, since: string | null = null): FlowReason => ({
  key,
  kind: key.split(':')[0]!,
  text,
  count,
  since,
  sinceBasis: 'state_entered',
});
const person = (subject: string, more: Partial<FlowPerson> = {}): FlowPerson => ({
  subject,
  open: 4,
  yours: 1,
  stuck: 1,
  onTrack: 2,
  unassessed: 0,
  waitingFor: 0,
  waitingSince: null,
  ...more,
});

function view(page: Partial<FlowSnapshot>, { epoch = 0, search = '' } = {}) {
  const shown = parseFilters(search);
  const flow = { page: { ...flowFixture, ...page }, shown, epoch } as Flow;
  return <Sections flow={flow} filters={shown} setFilters={() => {}} />;
}
const show = (page: Partial<FlowSnapshot>, opts?: Parameters<typeof view>[1]) =>
  render(view(page, opts));

const section = (name: string) =>
  within(screen.getByRole('heading', { level: 2, name }).closest('section')!);
const needs = () => section('Needs you');
const stuck = () => section('Why work is stuck');
const people = () => section('People');
const rows = (s: { getAllByRole: (role: string) => HTMLElement[] }) => s.getAllByRole('listitem');
const click = (el: HTMLElement) => fireEvent.click(el);
const reasonButton = (words: RegExp) => stuck().getByRole('button', { name: words });
const getTasks = () =>
  vi.spyOn(api, 'getTasks').mockResolvedValue({ items: [task('t-9', 'Ninth')], next: null });
const five = ['a', 'b', 'c', 'd', 'e'].map((id) => task(id));
const many = Array.from({ length: 200 }, (_, i) => task(`t-${i}`));
const totals = (yours: number) => ({ ...flowFixture.totals, yours });

it('shows 3 rows, each with one reason and one link to the task', () => {
  const waiting = task('t-1', 'First');
  waiting.reasons = [reason('waiting_on:ada', 'ada'), reason('human_action:merge', 'merge')];
  show({ yours: [waiting, ...five], totals: totals(6) });
  expect(rows(needs())).toHaveLength(3);
  const row = within(rows(needs())[0]!);
  expect(row.getAllByRole('link')).toHaveLength(1);
  expect(row.getByRole('link', { name: 'First' })).toHaveAttribute(
    'href',
    '/overview?queue=all&task=rig-hq%2Ft-1',
  );
  row.getByText('Waiting on ada');
  expect(row.queryByText('Needs someone to merge')).toBeNull();
});

it('reveals the rest and focuses the first new row', () => {
  show({ yours: five, totals: totals(5) });
  click(needs().getByRole('button', { name: 'Show 2 more' }));
  expect(rows(needs())).toHaveLength(5);
  expect(needs().getByRole('link', { name: 'd' })).toHaveFocus();
  expect(needs().queryByRole('button')).toBeNull();
});

it('says how many more are in Tasks beyond the 200 HQ sends', () => {
  show({ yours: many, totals: totals(250) }, { search: '?repo=rig' });
  const more = () => needs().queryByRole('link', { name: '50 more are in Tasks' });
  expect(more()).toBeNull();
  click(needs().getByRole('button', { name: 'Show 197 more' }));
  expect(more()).toHaveAttribute('href', '/tasks?view=list&repo=rig&status=yours');
});

it('says so in the singular when one more is in Tasks', () => {
  show({ yours: many, totals: totals(201) });
  click(needs().getByRole('button', { name: 'Show 197 more' }));
  needs().getByRole('link', { name: '1 more is in Tasks' });
});

it('shows each reason with its count and longest wait, saying they can overlap', () => {
  show({
    asOf: '2026-11-30T12:00:00.000Z',
    reasons: [
      reason('human_action:merge', 'merge', 2, '2026-11-29T09:00:00.000Z'),
      reason('blocking_findings', 'Open blocking findings', 1),
    ],
  });
  expect(reasonButton(/Needs someone to merge/)).toHaveTextContent('2 tasks');
  expect(reasonButton(/Needs someone to merge/)).toHaveTextContent('longest wait 1d 3h');
  expect(reasonButton(/Open blocking findings/)).toHaveTextContent('1 task');
  expect(reasonButton(/Open blocking findings/)).toHaveTextContent('wait unknown');
  stuck().getByText('Reasons can overlap');
  expect(stuck().queryByText(/3 tasks/)).toBeNull();
});

it('asks for tasks only when a reason is opened, with the same filters as its link', async () => {
  const read = getTasks();
  show(
    { reasons: [reason('human_action:merge', 'merge')] },
    { search: '?team=core&repo=rig&dev=ann&state=verified&workflow=kit' },
  );
  expect(read).not.toHaveBeenCalled();
  click(reasonButton(/merge/));
  await screen.findByRole('link', { name: 'Ninth' });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith({
    team: 'core',
    repo: ['rig'],
    developer: ['ann'],
    state: ['verified'],
    workflow: 'kit',
    status: ['stuck'],
    reason: ['human_action:merge'],
    with_status: true,
    limit: 5,
  });
  expect(stuck().getByRole('link', { name: 'See all in Tasks' })).toHaveAttribute(
    'href',
    '/tasks?view=list&team=core&repo=rig&dev=ann&state=verified&workflow=kit' +
      '&status=stuck&reason=human_action%3Amerge',
  );
});

it('offers Retry beside a reason whose request failed, keeping the rest', async () => {
  const read = getTasks();
  read.mockRejectedValueOnce(new Error('down'));
  show({ reasons: [reason('limit_reached', 'Retry limit reached')], yours: five });
  click(reasonButton(/Retry limit reached/));
  const alert = await stuck().findByRole('alert');
  expect(rows(needs())).toHaveLength(3);
  click(within(alert).getByRole('button', { name: 'Retry' }));
  await stuck().findByRole('link', { name: 'Ninth' });
  expect(stuck().queryByRole('alert')).toBeNull();
});

it('filters by a chosen person through the URL, and clears on a second choice', async () => {
  window.history.replaceState(null, '', '/flow?repo=rig');
  vi.spyOn(api, 'getFlow').mockResolvedValue({ ...flowFixture, nextExpiry: null });
  render(<FlowPage />);
  await screen.findByRole('heading', { name: 'People' });
  const ada = () => people().getByRole('button', { name: /ada/ });
  click(ada());
  expect(window.location.search).toBe('?repo=rig&dev=ada');
  await act(async () => {});
  expect(ada()).toHaveAttribute('aria-pressed', 'true');
  click(ada());
  expect(window.location.search).toBe('?repo=rig');
  await act(async () => {});
});

it('links the waiting count into Tasks with waiting_on and the page filters', () => {
  show({ people: [person('ann', { waitingFor: 2 })] }, { search: '?repo=rig' });
  expect(people().getByRole('link', { name: '2 tasks wait for them' })).toHaveAttribute(
    'href',
    '/tasks?view=list&repo=rig&waiting_on=ann',
  );
});

it('shows 6 people, then the rest', () => {
  show({ people: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((s) => person(s)) });
  expect(rows(people())).toHaveLength(6);
  click(people().getByRole('button', { name: 'Show 2 more' }));
  expect(rows(people())).toHaveLength(8);
  expect(people().getByRole('button', { name: /g$/ })).toHaveFocus();
});

it('gives someone with no open tasks no filter button and no bar', () => {
  show({ people: [person('ann', { open: 0, waitingFor: 1 })] });
  people().getByText('ann');
  people().getByRole('link', { name: '1 task waits for them' });
  expect(people().queryByRole('button')).toBeNull();
  expect(people().queryByRole('img')).toBeNull();
});

it('keeps the chosen person listed when HQ no longer returns them', () => {
  const chose = vi.fn();
  const shown = parseFilters('?repo=rig&dev=ann');
  const flow = { page: { ...flowFixture, people: [] }, shown, epoch: 0 } as unknown as Flow;
  render(<Sections flow={flow} filters={shown} setFilters={chose} />);
  const ann = people().getByRole('button', { name: /ann/ });
  expect(ann).toHaveAttribute('aria-pressed', 'true');
  click(ann);
  expect(chose).toHaveBeenCalledWith({ ...shown, developers: [] });
});

it('keeps the chosen person in view beyond the first 6', () => {
  const everyone = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((s) => person(s));
  show({ people: everyone }, { search: '?dev=g' });
  expect(people().getByRole('button', { name: /g$/ })).toHaveAttribute('aria-pressed', 'true');
  click(people().getByRole('button', { name: 'Show 1 more' }));
  expect(rows(people())).toHaveLength(8);
  expect(people().getByRole('button', { name: /h$/ })).toHaveFocus();
});

it('gives each split bar a text equivalent', () => {
  show({
    people: [
      person('ann'),
      person('bo', { open: 1, yours: 0, stuck: 0, onTrack: 0, unassessed: 1 }),
    ],
  });
  people().getByRole('img', { name: '4 open: 1 yours, 1 stuck, 2 on track' });
  people().getByRole('img', { name: '1 open: 1 unassessed' });
});

const before = {
  yours: [task('a'), task('b')],
  reasons: [reason('human_action:merge', 'merge'), reason('limit_reached', 'Retry limit reached')],
  people: [person('ann'), person('bo')],
};
const after = {
  yours: [task('c'), task('b'), task('a')],
  reasons: [reason('inactive', 'No activity'), ...[...before.reasons].reverse()],
  people: [person('cy'), person('bo'), person('ann')],
};
it('keeps rows in place, open and focused through a live refresh', async () => {
  const read = getTasks();
  const page = show(before);
  click(reasonButton(/merge/));
  await screen.findByRole('link', { name: 'Ninth' });
  needs().getByRole('link', { name: 'b' }).focus();
  page.rerender(view(after));
  expect(needs().getByRole('link', { name: 'b' })).toHaveFocus();
  expect(rows(needs()).map((r) => within(r).getByRole('link').textContent)).toEqual([
    'a',
    'b',
    'c',
  ]);
  expect(reasonButton(/merge/)).toHaveAttribute('aria-expanded', 'true');
  expect(reasonButton(/merge/).closest('li')).toBe(
    stuck().getAllByRole('button')[0]!.closest('li'),
  );
  expect(
    stuck().getAllByRole('button')[stuck().getAllByRole('button').length - 1],
  ).toHaveTextContent('No activity');
  expect(
    people()
      .getAllByRole('button')
      .map((b) => b.getAttribute('data-subject')),
  ).toEqual(['ann', 'bo', 'cy']);
  expect(read).toHaveBeenCalledTimes(1);
});

it('re-sorts rows after a reader refresh', () => {
  const page = show(before);
  page.rerender(view(after, { epoch: 1 }));
  expect(rows(needs()).map((r) => within(r).getByRole('link').textContent)).toEqual([
    'c',
    'b',
    'a',
  ]);
  expect(stuck().getAllByRole('button')[0]).toHaveTextContent('No activity');
  expect(people().getAllByRole('button')[0]).toHaveAttribute('data-subject', 'cy');
});

it('reads an open reason again when its count changes', async () => {
  const read = getTasks();
  const page = show({ reasons: [reason('human_action:merge', 'merge', 1)] });
  click(reasonButton(/merge/));
  await screen.findByRole('link', { name: 'Ninth' });
  read.mockResolvedValue({ items: [task('t-9', 'Ninth'), task('t-10', 'Tenth')], next: null });
  page.rerender(view({ reasons: [reason('human_action:merge', 'merge', 2)] }));
  await screen.findByRole('link', { name: 'Tenth' });
});

const merge = (count = 2, since: string | null = null) => ({
  reasons: [reason('human_action:merge', 'merge', count, since)],
});
const answer = (...ids: string[]) => ({ items: ids.map((id) => task(id)), next: null });
const listed = () =>
  stuck()
    .queryAllByRole('link')
    .map((a) => a.textContent)
    .filter((t) => t !== 'See all in Tasks');
const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(...ids: string[]) {
  vi.useFakeTimers();
  const read = vi.spyOn(api, 'getTasks').mockResolvedValue(answer(...ids));
  const page = show(merge());
  click(reasonButton(/merge/));
  await tick();
  return { read, page };
}

it('re-sorts an opened reason after a reader refresh', async () => {
  const { read, page } = await open('a', 'b');
  read.mockResolvedValue(answer('c', 'b', 'a'));
  page.rerender(view(merge(), { epoch: 1 }));
  await tick();
  expect(listed()).toEqual(['c', 'b', 'a']);
});

it('reads an opened reason again when its since changes', async () => {
  const { read, page } = await open('a');
  await tick(20_000);
  page.rerender(view(merge(2, '2026-11-29T09:00:00.000Z')));
  expect(read).toHaveBeenCalledTimes(2);
  // The 30 seconds start again from that read.
  await tick(29_999);
  expect(read).toHaveBeenCalledTimes(2);
});

it('reads an opened reason every 30 seconds, keeping its rows in place', async () => {
  const { read } = await open('a', 'b');
  read.mockResolvedValue(answer('c', 'b', 'a'));
  await tick(29_999);
  expect(read).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(listed()).toEqual(['a', 'b', 'c']);
  await tick(30_000);
  expect(read).toHaveBeenCalledTimes(3);
});

it('stops reading a reason that is closed or unmounted', async () => {
  const { read, page } = await open('a');
  click(reasonButton(/merge/));
  await tick(60_000);
  expect(read).toHaveBeenCalledTimes(1);
  click(reasonButton(/merge/));
  await tick();
  page.unmount();
  await tick(60_000);
  expect(read).toHaveBeenCalledTimes(2);
});

it('keeps the rows when reading a reason again fails', async () => {
  const { read } = await open('a', 'b');
  read.mockRejectedValue(new Error('down'));
  await tick(30_000);
  stuck().getByRole('alert');
  expect(listed()).toEqual(['a', 'b']);
});

it('drops an answer for filters the reader has left', async () => {
  vi.useFakeTimers();
  let late: (page: ReturnType<typeof answer>) => void = () => {};
  vi.spyOn(api, 'getTasks')
    .mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
    .mockResolvedValue(answer('new'));
  const page = show(merge());
  click(reasonButton(/merge/));
  page.rerender(view(merge(), { search: '?repo=rig' }));
  await tick();
  await act(async () => late(answer('old')));
  expect(listed()).toEqual(['new']);
});

const hide = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};

it('stops reading an opened reason while the tab is hidden, and reads when shown', async () => {
  const { read } = await open('a');
  hide(true);
  await tick(90_000);
  expect(read).toHaveBeenCalledTimes(1);
  hide(false);
  await tick();
  expect(read).toHaveBeenCalledTimes(2);
  await tick(30_000);
  expect(read).toHaveBeenCalledTimes(3);
});

const retry = () => stuck().getByRole('button', { name: 'Retry' });
const opened = () => stuck().getByRole('link', { name: 'See all in Tasks' }).parentElement;

it('keeps the rows and focus through a Retry, also when the retry fails', async () => {
  const { read } = await open('a', 'b');
  read.mockRejectedValue(new Error('down'));
  await tick(30_000);
  let fail: (error: Error) => void = () => {};
  read.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  retry().focus();
  click(retry());
  // The rows stay marked as old until a read succeeds.
  stuck().getByRole('alert');
  expect(listed()).toEqual(['a', 'b']);
  expect(retry()).toHaveFocus();
  await act(async () => fail(new Error('down')));
  stuck().getByRole('alert');
  expect(listed()).toEqual(['a', 'b']);
});

it('says it is loading while retrying a read that showed no rows', async () => {
  const read = getTasks();
  read.mockRejectedValueOnce(new Error('down'));
  show(merge());
  click(reasonButton(/merge/));
  await stuck().findByRole('alert');
  read.mockReturnValueOnce(new Promise(() => {}));
  click(retry());
  stuck().getByRole('status');
});

it('recovers 30 seconds after a failed read, moving focus off the removed Retry', async () => {
  const { read } = await open('a');
  read.mockRejectedValueOnce(new Error('down'));
  await tick(30_000);
  retry().focus();
  const focus = vi.spyOn(opened()!, 'focus');
  read.mockResolvedValue(answer('a', 'b'));
  await tick(30_000);
  expect(stuck().queryByRole('alert')).toBeNull();
  expect(listed()).toEqual(['a', 'b']);
  expect(opened()).toHaveFocus();
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
});

it('drops a failure for filters the reader has left', async () => {
  vi.useFakeTimers();
  let fail: (error: Error) => void = () => {};
  vi.spyOn(api, 'getTasks')
    .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
    .mockResolvedValue(answer('new'));
  const page = show(merge());
  click(reasonButton(/merge/));
  page.rerender(view(merge(), { search: '?repo=rig' }));
  await tick();
  await act(async () => fail(new Error('down')));
  expect(stuck().queryByRole('alert')).toBeNull();
  expect(listed()).toEqual(['new']);
});

it('shows no rows of the old filters when the read for new ones fails', async () => {
  const { read, page } = await open('a');
  read.mockRejectedValue(new Error('down'));
  page.rerender(view(merge(), { search: '?repo=rig' }));
  await tick();
  stuck().getByRole('alert');
  expect(listed()).toEqual([]);
});

it.each([
  ['the waiting link', 1],
  ['the row', 0],
])('focuses %s when the first new person has no button', (_, waitingFor) => {
  const idle = ['g', 'h'].map((s) => person(s, { open: 0, waitingFor }));
  show({ people: [...['a', 'b', 'c', 'd', 'e', 'f'].map((s) => person(s)), ...idle] });
  click(people().getByRole('button', { name: 'Show 2 more' }));
  const row = rows(people())[6]!;
  expect(waitingFor ? within(row).getByRole('link') : row).toHaveFocus();
});

it('presses and chooses from the chosen filters, and links with the shown ones', () => {
  const chose = vi.fn();
  const shown = parseFilters('?repo=rig&dev=ann');
  const filters = parseFilters('?repo=hq&dev=bo');
  const page = { ...flowFixture, people: [person('ann', { waitingFor: 1 }), person('bo')] };
  const flow = { page, shown, epoch: 0 } as unknown as Flow;
  render(<Sections flow={flow} filters={filters} setFilters={chose} />);
  const button = (name: RegExp) => people().getByRole('button', { name });
  expect(button(/bo$/)).toHaveAttribute('aria-pressed', 'true');
  expect(button(/ann$/)).toHaveAttribute('aria-pressed', 'false');
  click(button(/ann$/));
  expect(chose).toHaveBeenCalledWith({ ...filters, developers: ['ann'] });
  expect(people().getByRole('link', { name: '1 task waits for them' })).toHaveAttribute(
    'href',
    '/tasks?view=list&repo=rig&dev=ann&waiting_on=ann',
  );
});

it('offers no more people when the only one beyond 6 is chosen', () => {
  show({ people: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((s) => person(s)) }, { search: '?dev=g' });
  expect(rows(people())).toHaveLength(7);
  expect(people().queryByRole('button', { name: /more/ })).toBeNull();
});

it('moves focus to the People heading when clearing removes the pressed button', () => {
  const listedPeople = [person('ann', { open: 0, waitingFor: 1 }), person('bo')];
  const page = show({ people: listedPeople }, { search: '?dev=ann' });
  people().getByRole('button', { name: /ann/ }).focus();
  page.rerender(view({ people: listedPeople }));
  expect(screen.getByRole('heading', { name: 'People' })).toHaveFocus();
});

const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((s) => person(s));
const zed = person('zed', { open: 1 });
const zedButton = () => people().getByRole('button', { name: /zed/ });
/** zed is chosen and alone; clearing keeps the row until the new page re-sorts it out of view. */
const onlyZed = () => show({ people: [zed] }, { search: '?dev=zed' });
const everyone = () => view({ people: [...seven, zed] }, { epoch: 1 });

it('keeps focus on the pressed button of someone with open tasks when clearing', () => {
  const page = onlyZed();
  zedButton().focus();
  click(zedButton());
  page.rerender(view({ people: [zed] }));
  expect(zedButton()).toHaveFocus();
});

it('moves focus to the People heading when a new page hides the focused row', () => {
  const page = onlyZed();
  zedButton().focus();
  const heading = screen.getByRole('heading', { name: 'People' });
  const focus = vi.spyOn(heading, 'focus');
  page.rerender(everyone());
  expect(people().queryByRole('button', { name: /zed/ })).toBeNull();
  expect(heading).toHaveFocus();
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
});

it.each([
  ['moved to another section', () => needs().getByRole('link', { name: 'a' }).focus()],
  ['left for the page itself', () => zedButton().blur()],
])('leaves focus alone when the reader has %s', (_, leave) => {
  const page = show({ people: [zed], yours: five }, { search: '?dev=zed' });
  zedButton().focus();
  leave();
  const at = document.activeElement;
  page.rerender(view({ people: [...seven, zed], yours: five }, { epoch: 1 }));
  expect(document.activeElement).toBe(at);
});

it('presses nobody when two people are chosen', () => {
  show({ people: [person('ann'), person('bo')] }, { search: '?dev=ann&dev=bo' });
  for (const name of [/ann$/, /bo$/]) {
    expect(people().getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false');
  }
});

it('draws no bar for a chosen person with no open tasks', () => {
  show({ people: [] }, { search: '?dev=ann' });
  people().getByRole('button', { name: /ann/ });
  expect(people().queryByRole('img')).toBeNull();
});

it('lists no rows of the old filters while the read for new ones is in flight', async () => {
  const { read, page } = await open('a');
  read.mockReturnValue(new Promise(() => {}));
  page.rerender(view(merge(), { search: '?repo=rig' }));
  stuck().getByRole('status');
  expect(listed()).toEqual([]);
});

/** An opened reason whose reads stay unanswered until the test settles them. */
async function stalled() {
  vi.useFakeTimers();
  const reads: { resolve: (p: ReturnType<typeof answer>) => void; reject: (e: Error) => void }[] =
    [];
  const read = vi
    .spyOn(api, 'getTasks')
    .mockImplementation(() => new Promise((resolve, reject) => reads.push({ resolve, reject })));
  const page = show(merge(1));
  click(reasonButton(/merge/));
  page.rerender(view(merge(2)));
  return { read, reads };
}

it('shows an answer that a newer read has not overtaken', async () => {
  const { read, reads } = await stalled();
  await act(async () => reads[0]!.resolve(answer('a')));
  expect(listed()).toEqual(['a']);
  // Only the newest read starts the next poll.
  await tick(60_000);
  expect(read).toHaveBeenCalledTimes(2);
  await act(async () => reads[1]!.resolve(answer('b')));
  expect(listed()).toEqual(['b']);
});

it('drops an answer older than one already shown', async () => {
  const { reads } = await stalled();
  await act(async () => reads[1]!.resolve(answer('b')));
  await act(async () => reads[0]!.resolve(answer('a')));
  expect(listed()).toEqual(['b']);
});

it('ignores the failure of a read that is not the newest', async () => {
  const { reads } = await stalled();
  await act(async () => reads[0]!.reject(new Error('down')));
  expect(stuck().queryByRole('alert')).toBeNull();
  stuck().getByRole('status');
});

const headingOf = (name: string) => screen.getByRole('heading', { level: 2, name });

it('moves focus to the Needs you heading when a refresh removes the focused task', () => {
  const page = show({ yours: five });
  needs().getByRole('link', { name: 'b' }).focus();
  const focus = vi.spyOn(headingOf('Needs you'), 'focus');
  page.rerender(view({ yours: [task('a')] }));
  expect(headingOf('Needs you')).toHaveFocus();
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
});

it('leaves focus alone when the whole section goes', () => {
  const page = show({ yours: five });
  needs().getByRole('link', { name: 'b' }).focus();
  page.rerender(view({ yours: [] }));
  expect(document.body).toHaveFocus();
});

it('moves focus to the opened reason when a re-read removes the focused task', async () => {
  const { read } = await open('a', 'b');
  stuck().getByRole('link', { name: 'b' }).focus();
  const focus = vi.spyOn(opened()!, 'focus');
  read.mockResolvedValue(answer('a'));
  await tick(30_000);
  expect(opened()).toHaveFocus();
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
});

it('moves focus to the section heading when a refresh removes the focused reason', () => {
  const limit = reason('limit_reached', 'Retry limit reached');
  const page = show({ reasons: [reason('human_action:merge', 'merge'), limit] });
  reasonButton(/merge/).focus();
  const focus = vi.spyOn(headingOf('Why work is stuck'), 'focus');
  page.rerender(view({ reasons: [limit] }));
  expect(headingOf('Why work is stuck')).toHaveFocus();
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
});
