import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  developersFixture,
  reposFixture,
  tasksFixture,
  teamsFixture,
} from '../../api/fixtures';
import { taskKey, type TaskSummary } from '../../api/types';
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
  it('finds a task by lower-case ticket key, Tickets first', () => {
    const items = searchItems(ticket.toLowerCase(), source);
    const first = items.find((i) => i.group === 'Tickets');
    expect(first).toMatchObject({ kind: 'ticket', key: taskKey(ticketTask.repo, ticketTask.id) });
    expect(items[0]!.group).not.toBe('Repos');
  });

  it('ranks the exact ticket key before longer matches', () => {
    const items = searchItems(ticket, source).filter((i) => i.kind === 'ticket');
    expect(items[0]).toMatchObject({ ticket });
  });

  it('finds a task by title fragment, short, id and slug', () => {
    const t = tasksFixture[2]!;
    for (const q of [t.title, t.short, t.id, t.slug]) {
      expect(searchItems(q, source)).toContainEqual(
        expect.objectContaining({ kind: 'task', key: taskKey(t.repo, t.id) }),
      );
    }
  });

  it('ranks exact short before substring matches', () => {
    const items = searchItems('t-0001', source);
    expect(items[0]).toMatchObject({ kind: 'task', task: { short: 't-0001' } });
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
    const ev = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true, bubbles: true });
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
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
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
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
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
