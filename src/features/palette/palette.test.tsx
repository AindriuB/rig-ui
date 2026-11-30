import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { developersFixture, reposFixture, tasksFixture, teamsFixture } from '../../api/fixtures';
import { taskKey, type TaskKey, type TaskSummary } from '../../api/types';
import { resetStore, useStore } from '../../state';
import { CommandPalette, PaletteTrigger, resetPalette, searchItems } from '.';

const tasks = new Map(tasksFixture.map((t) => [taskKey(t.repo, t.id), t]));
const source = { tasks, repos: reposFixture, developers: developersFixture, teams: teamsFixture };
const ticketTask = tasksFixture.find((t) => t.external)!;
const ticket = ticketTask.external!.split(':')[1]!;

function setPlatform(p: string) {
  Object.defineProperty(navigator, 'platform', { value: p, configurable: true });
}

beforeEach(() => {
  resetStore();
  resetPalette();
  useStore.setState({
    tasks,
    repos: reposFixture,
    developers: developersFixture,
    teams: teamsFixture,
  });
  setPlatform('Linux x86_64');
});

describe('searchItems', () => {
  it('returns an exact lower-case ticket key as the Best match, ahead of every group', () => {
    const items = searchItems(ticket.toLowerCase(), source);
    expect(items[0]).toMatchObject({ kind: 'best', key: taskKey(ticketTask.repo, ticketTask.id) });
    expect(items.slice(1).some((i) => i.kind === 'best')).toBe(false);
  });

  it('records the key the query matched on the Best match', () => {
    expect(searchItems(ticket.toLowerCase(), source)[0]).toMatchObject({ matched: ticket });
    const t = tasksFixture[2]!;
    expect(searchItems(t.short, source)[0]).toMatchObject({ matched: t.short });
  });

  it('returns an exact short and an exact id as the Best match', () => {
    const t = tasksFixture[2]!;
    for (const q of [t.short, t.id.toUpperCase()]) {
      expect(searchItems(q, source)[0]).toMatchObject({ kind: 'best', key: taskKey(t.repo, t.id) });
    }
  });

  it('ranks the exact ticket key before longer matches', () => {
    const longer = {
      ...tasksFixture[0]!,
      id: 'long-1',
      short: 'long-1',
      external: `jira:${ticket}5`,
    };
    const m = new Map<TaskKey, TaskSummary>([[taskKey(longer.repo, longer.id), longer], ...tasks]);
    const items = searchItems(ticket, { ...source, tasks: m }).filter((i) => i.kind === 'ticket');
    expect(items.map((i) => i.kind === 'ticket' && i.ticket)).toEqual([ticket, `${ticket}5`]);
  });

  it('finds a task by title fragment, short, id and slug', () => {
    const t = tasksFixture[2]!;
    for (const q of [t.title, t.short, t.id, t.slug]) {
      expect(searchItems(q, source)).toContainEqual(
        expect.objectContaining({ kind: 'task', key: taskKey(t.repo, t.id) }),
      );
    }
  });

  it('finds a task by a strict title fragment that matches no short, id, slug or ticket', () => {
    const t = {
      ...tasksFixture[0]!,
      id: 'aa-1',
      short: 'aa-1',
      slug: 'aa-slug',
      title: 'Quux frobnicate widget',
      external: 'jira:AA-9',
    };
    const m = new Map<TaskKey, TaskSummary>([[taskKey(t.repo, t.id), t]]);
    const items = searchItems('frobnicate', { ...source, tasks: m });
    expect(items).toEqual([expect.objectContaining({ kind: 'task', key: taskKey(t.repo, t.id) })]);
  });

  it('orders a query that hits all five groups as Tasks, Tickets, Repos, Developers, Teams', () => {
    const t = {
      ...tasksFixture[0]!,
      id: 'zq-1',
      short: 'zq-1',
      slug: 'zq-slug',
      title: 'zq title',
      external: 'jira:ZQ-7',
    };
    const t2 = {
      ...t,
      id: 'other',
      short: 'other',
      slug: 'other',
      title: 'other',
      external: 'jira:ZQ-8',
    };
    const m = new Map<TaskKey, TaskSummary>([
      [taskKey(t.repo, t.id), t],
      [taskKey(t2.repo, t2.id), t2],
    ]);
    const items = searchItems('zq', {
      tasks: m,
      repos: [{ ...reposFixture[0]!, key: 'zq-repo' }],
      developers: [{ ...developersFixture[0]!, subject: 'zq-dev' }],
      teams: [{ ...teamsFixture[0]!, name: 'zq-team' }],
    });
    expect(items.map((i) => i.group)).toEqual([
      'Tasks',
      'Tickets',
      'Tickets',
      'Repos',
      'Developers',
      'Teams',
    ]);
  });

  it('ranks exact short before substring matches in Tasks', () => {
    const t = tasksFixture[0]!;
    const longer = {
      ...t,
      id: `${t.id}1`,
      short: `${t.short}1`,
      slug: 'zz-longer',
      title: 'zz longer',
    };
    const m = new Map<TaskKey, TaskSummary>([[taskKey(longer.repo, longer.id), longer], ...tasks]);
    const items = searchItems(t.short, { ...source, tasks: m }).filter((i) => i.kind === 'task');
    expect(items.map((i) => i.kind === 'task' && i.task.short)).toEqual([t.short, longer.short]);
  });

  it('keeps the Best match when more than 50 items match, and the most recently updated of several', () => {
    const many = new Map<string, TaskSummary>();
    for (let i = 0; i < 80; i++) {
      const t = {
        ...tasksFixture[0]!,
        id: `x-${i}`,
        short: `x-${i}`,
        updated: '2026-01-01T00:00:00Z',
      };
      many.set(taskKey(t.repo, t.id), t);
    }
    const dup = {
      ...tasksFixture[0]!,
      id: 'x-1',
      repo: 'other',
      short: 'x-1',
      updated: '2026-06-01T00:00:00Z',
    };
    many.set(taskKey(dup.repo, dup.id), dup);
    const items = searchItems('x-1', { ...source, tasks: many as typeof tasks });
    expect(items[0]).toMatchObject({ kind: 'best', key: taskKey('other', 'x-1') });
    const wide = searchItems('x-', { ...source, tasks: many as typeof tasks });
    expect(wide).toHaveLength(50);
  });

  it('keeps an exact-short Best match first when over 50 other items match', () => {
    const many = new Map<string, TaskSummary>();
    for (let i = 0; i < 80; i++) {
      const t = { ...tasksFixture[0]!, id: `item-${i}`, short: `item-${i}` };
      many.set(taskKey(t.repo, t.id), t);
    }
    const exact = { ...tasksFixture[0]!, id: 'item', short: 'item' };
    many.set(taskKey(exact.repo, exact.id), exact);
    const items = searchItems('item', { ...source, tasks: many as typeof tasks });
    expect(items).toHaveLength(50);
    expect(items[0]).toMatchObject({ kind: 'best', key: taskKey(exact.repo, exact.id) });
  });

  it('finds a repo key, a developer subject and a team', () => {
    expect(searchItems(reposFixture[0]!.key, source)).toContainEqual(
      expect.objectContaining({ kind: 'repo', repo: reposFixture[0]!.key }),
    );
    expect(searchItems(developersFixture[0]!.subject, source)).toContainEqual(
      expect.objectContaining({ kind: 'developer' }),
    );
    expect(searchItems(teamsFixture[0]!.name, source)).toContainEqual(
      expect.objectContaining({ kind: 'team' }),
    );
  });

  it('caps at 50 and orders groups', () => {
    const many = new Map<string, TaskSummary>();
    for (let i = 0; i < 80; i++) {
      const t = { ...tasksFixture[0]!, id: `x-${i}`, short: `x-${i}`, external: `jira:K-${i}` };
      many.set(taskKey(t.repo, t.id), t);
    }
    const items = searchItems('x-', { ...source, tasks: many as typeof tasks });
    expect(items).toHaveLength(50);
    const all = searchItems('k-', { ...source, tasks: many as typeof tasks });
    expect(all).toHaveLength(50);
    const order = ['Tasks', 'Tickets', 'Repos', 'Developers', 'Teams'];
    const idx = searchItems('a', source).map((i) => order.indexOf(i.group));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
  });

  it('returns no task items for an empty query', () => {
    const items = searchItems('  ', source);
    expect(items.some((i) => i.kind === 'task' || i.kind === 'ticket')).toBe(false);
  });
});

describe('PaletteTrigger', () => {
  it('shows Ctrl K off Mac and ⌘K on Mac', () => {
    const a = render(<PaletteTrigger />);
    expect(screen.getByText('Ctrl K')).toBeInTheDocument();
    a.unmount();
    setPlatform('MacIntel');
    render(<PaletteTrigger />);
    expect(screen.getByText('⌘K')).toBeInTheDocument();
  });
});

describe('CommandPalette', () => {
  it('Ctrl+K opens, Escape closes and focus returns', async () => {
    render(
      <>
        <button>before</button>
        <CommandPalette />
      </>,
    );
    const before = screen.getByText('before');
    before.focus();
    const ev = new KeyboardEvent('keydown', {
      key: 'k',
      ctrlKey: true,
      cancelable: true,
      bubbles: true,
    });
    act(() => {
      document.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(true);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(before).toHaveFocus());
  });

  it('Meta+K opens on Mac and Ctrl+K does not', async () => {
    setPlatform('MacIntel');
    render(<CommandPalette />);
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
      );
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }),
      );
    });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('the trigger opens the dialog', async () => {
    render(
      <>
        <PaletteTrigger />
        <CommandPalette />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: /go to/i }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  async function pick(query: string, optionText: RegExp | string) {
    render(<CommandPalette />);
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
      );
    });
    const input = await screen.findByRole('combobox');
    fireEvent.change(input, { target: { value: query } });
    const opt = await screen.findByRole('option', { name: optionText });
    fireEvent.click(opt);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  }

  it('selecting a task or ticket opens its run', async () => {
    await pick(ticket, new RegExp(`^${ticket}`));
    expect(useStore.getState().runTask).toBe(taskKey(ticketTask.repo, ticketTask.id));
    expect(useStore.getState().portalTab).toBe('run');
  });

  it('Enter opens the exact ticket match, not an earlier substring match (AC7)', async () => {
    const base = tasksFixture[0]!;
    const b = {
      ...base,
      id: 'b-1',
      short: 'b-1',
      slug: 'b-1',
      title: 'Follow-up to PROJ-12',
      external: null,
    };
    const a = {
      ...base,
      id: 'a-1',
      short: 'a-1',
      slug: 'a-1',
      title: 'Alpha',
      external: 'jira:PROJ-12',
    };
    useStore.setState({
      tasks: new Map<TaskKey, TaskSummary>([
        [taskKey(b.repo, b.id), b],
        [taskKey(a.repo, a.id), a],
      ]),
    });
    render(<CommandPalette />);
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
      );
    });
    const input = await screen.findByRole('combobox');
    fireEvent.change(input, { target: { value: 'PROJ-12' } });
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(1));
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(useStore.getState().runTask).toBe(taskKey(a.repo, a.id));
  });

  it('selecting a task by title opens its run', async () => {
    const t = tasksFixture[2]!;
    await pick(t.title, new RegExp(`^${t.short}`));
    expect(useStore.getState().runTask).toBe(taskKey(t.repo, t.id));
  });

  it('selecting a repo adds it to the filters', async () => {
    await pick('rig-ui', /^rig-ui$/);
    expect(useStore.getState().filters.repos).toEqual(['rig-ui']);
  });

  it('selecting a developer adds it to the filters', async () => {
    const d = developersFixture[0]!.subject;
    await pick(d, new RegExp(`${d}$`));
    expect(useStore.getState().filters.developers).toEqual([d]);
  });

  it('selecting a team sets filters.team', async () => {
    const t = teamsFixture[0]!.name;
    await pick(t, new RegExp(`^${t}$`));
    expect(useStore.getState().filters.team).toBe(t);
  });
});
