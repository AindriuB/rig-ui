import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_NOW, tasksFixture, teamsFixture } from '../../api/fixtures';
import { taskKey, type TaskSummary } from '../../api/types';
import { filterTasks, resetStore, useStore, visibleTasks } from '../../state';
import { buildRows, csvFilename, csvOf, downloadCsv } from './csv';
import { TasksPanel } from './index';

const KEY = 'rig-ui.views.v1';

function seed(tasks: TaskSummary[] = tasksFixture) {
  resetStore();
  useStore.setState({
    tasks: new Map(tasks.map((t) => [taskKey(t.repo, t.id), t])),
    teams: teamsFixture,
  });
}

/** A fresh copy of the module, which reads storage on load. */
async function fresh() {
  vi.resetModules();
  return import('./views');
}

/** Fresh views and components sharing one views module. */
async function freshAll() {
  vi.resetModules();
  const [views, index, state, fx] = await Promise.all([
    import('./views'),
    import('./index'),
    import('../../state'),
    import('../../api/fixtures'),
  ]);
  state.useStore.setState({
    tasks: new Map(fx.tasksFixture.map((t) => [taskKey(t.repo, t.id), t])),
    teams: fx.teamsFixture,
  });
  return { views, store: state.useStore, ...index };
}

/** Minimal RFC 4180 parser. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(cur);
      cur = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
      i++;
    } else cur += c;
  }
  row.push(cur);
  rows.push(row);
  return rows;
}

beforeEach(() => {
  localStorage.clear();
  seed();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('views storage', () => {
  it('AC1 saves in the stated shape and a reload reads it back', async () => {
    let m = await fresh();
    useStore.getState().setFilters({ repos: ['rig-ui'], team: 'interface' });
    useStore.getState().setFlowMode('byDeveloper');
    const { filters, flowMode, portalTab } = useStore.getState();
    expect(m.saveView('Mine', { filters, flowMode, portalTab })).toBeNull();
    const stored = JSON.parse(localStorage.getItem(KEY)!);
    expect(stored.version).toBe(1);
    expect(stored.views).toHaveLength(1);
    expect(stored.views[0]).toMatchObject({
      name: 'Mine',
      filters: { team: 'interface', repos: ['rig-ui'], developers: [], states: [] },
      flowMode: 'byDeveloper',
      portalTab: 'flow',
    });
    expect(stored.views[0].id).toBeTruthy();
    expect(Date.parse(stored.views[0].createdAt)).not.toBeNaN();
    m = await fresh();
    expect(m.getViews().map((v) => v.name)).toEqual(['Mine']);
  });

  it('AC1 refuses empty, 61-character and duplicate names with a message', async () => {
    const m = await fresh();
    const cap = {
      filters: useStore.getState().filters,
      flowMode: 'combined',
      portalTab: 'flow',
    } as const;
    expect(m.saveView('   ', cap)).toMatch(/required/i);
    expect(m.saveView('x'.repeat(61), cap)).toMatch(/60/);
    expect(m.saveView('x'.repeat(60), cap)).toBeNull();
    expect(m.saveView('Mine', cap)).toBeNull();
    expect(m.saveView('mINE', cap)).toMatch(/exists/i);
    expect(m.getViews()).toHaveLength(2);
  });

  it('skips malformed stored views element by element, warning once', async () => {
    const good = {
      id: 'g',
      name: 'G',
      filters: { team: 'interface', repos: [], developers: [], states: [] },
      flowMode: 'combined',
      portalTab: 'flow',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const raw = JSON.stringify({ version: 1, views: [{ id: 'a', name: 'A' }, null, 3, good] });
    localStorage.setItem(KEY, raw);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const m = await fresh();
    expect(m.getViews()).toEqual([good]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not lose a view saved in another tab', async () => {
    const tabA = await fresh();
    const tabB = await fresh();
    const cap = {
      filters: useStore.getState().filters,
      flowMode: 'combined',
      portalTab: 'flow',
    } as const;
    expect(tabA.saveView('X', cap)).toBeNull();
    expect(tabB.saveView('x', cap)).toMatch(/exists/i);
    expect(tabB.saveView('Y', cap)).toBeNull();
    const names = JSON.parse(localStorage.getItem(KEY)!).views.map((v: { name: string }) => v.name);
    expect(names).toEqual(['X', 'Y']);
  });

  it.each([
    ['bad JSON', '{nope'],
    ['version 2', JSON.stringify({ version: 2, views: [] })],
  ])('AC2 %s loads as no views, warns once, leaves storage unchanged', async (_n, raw) => {
    localStorage.setItem(KEY, raw);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const m = await fresh();
    expect(m.getViews()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(KEY)).toBe(raw);
  });

  it('AC4 rename and delete update storage; a duplicate rename is refused', async () => {
    const m = await fresh();
    const cap = {
      filters: useStore.getState().filters,
      flowMode: 'combined',
      portalTab: 'flow',
    } as const;
    m.saveView('A', cap);
    m.saveView('B', cap);
    const [a, b] = m.getViews();
    expect(m.renameView(a!.id, 'b')).toMatch(/exists/i);
    expect(m.renameView(a!.id, 'A2')).toBeNull();
    expect(
      JSON.parse(localStorage.getItem(KEY)!).views.map((v: { name: string }) => v.name),
    ).toEqual(['A2', 'B']);
    m.deleteView(b!.id);
    expect(JSON.parse(localStorage.getItem(KEY)!).views).toHaveLength(1);
  });
});

describe('SavedViewsSection', () => {
  it('clears a global task selection when reapplying a saved view of another version', async () => {
    const { SavedViewsSection, store, views } = await freshAll();
    const queueWorkflow = 'default v2';
    store.setState({ queueWorkflow });
    views.saveView('Second', {
      filters: store.getState().filters,
      flowMode: 'combined',
      portalTab: 'flow',
      queueWorkflow,
    });
    const first = tasksFixture.find((t) => t.workflow.version === 1)!;
    store.getState().openRun(taskKey(first.repo, first.id));
    expect(store.getState().queueWorkflow).toBe(queueWorkflow);
    expect(store.getState().selection.kind).toBe('task');
    render(<SavedViewsSection />);
    fireEvent.click(screen.getByRole('button', { name: /Second/ }));
    expect(store.getState()).toMatchObject({
      queueWorkflow,
      portalTab: 'flow',
      selection: { kind: 'none' },
    });
  });

  it('AC1/AC3 saves through the form, shows errors, and applies a view', async () => {
    const { SavedViewsSection, store } = await freshAll();
    store.getState().setFilters({ repos: ['rig-ui'] });
    store.getState().setFlowMode('byDeveloper');
    store.getState().setPortalTab('metrics');
    render(<SavedViewsSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Save current view' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/required/i);
    fireEvent.change(screen.getByLabelText('View name'), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const expected = filterTasks(
      tasksFixture,
      { repos: ['rig-ui'], developers: [], states: [] },
      teamsFixture,
    ).length;
    const btn = screen.getByRole('button', { name: /Mine/ });
    expect(btn).toHaveTextContent(`Mine${expected}`);
    store.getState().clearFilters();
    store.getState().setFlowMode('combined');
    store.getState().setPortalTab('flow');
    fireEvent.click(btn);
    const s = store.getState();
    expect(s.filters.repos).toEqual(['rig-ui']);
    expect(s.flowMode).toBe('byDeveloper');
    expect(s.portalTab).toBe('metrics');
  });
});

describe('ReportsPanel', () => {
  it('AC4 renames, and deletes only after confirmation', async () => {
    const { views: m, store, ReportsPanel } = await freshAll();
    m.saveView('Waiting', {
      filters: store.getState().filters,
      flowMode: 'combined',
      portalTab: 'flow',
    });
    render(<ReportsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByLabelText('Rename Waiting'), { target: { value: 'Blocked' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('button', { name: 'Blocked' })).toBeInTheDocument();
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(KEY)!).views).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(JSON.parse(localStorage.getItem(KEY)!).views).toHaveLength(0);
  });
});

describe('TasksPanel', () => {
  const ids = () =>
    within(screen.getByRole('table'))
      .getAllByRole('row')
      .slice(1)
      .map((r) => `${r.children[0]!.textContent}/${r.children[1]!.textContent}`);

  it('AC5 lists exactly visibleTasks', () => {
    useStore.getState().setFilters({ repos: ['rig-ui'] });
    render(<TasksPanel />);
    const want = visibleTasks(useStore.getState()).map((t) => taskKey(t.repo, t.id));
    expect(ids().sort()).toEqual([...want].sort());
    expect(want.length).toBeGreaterThan(0);
  });

  it('AC5 sorts by a clicked column, reverses on the second click, and a row click selects', () => {
    render(<TasksPanel />);
    const head = screen.getByRole('button', { name: /^Repo/ });
    fireEvent.click(head);
    const asc = ids();
    expect(asc.map((i) => i.split('/')[0])).toEqual(
      [...asc.map((i) => i.split('/')[0]!)].sort((a, b) => a.localeCompare(b)),
    );
    fireEvent.click(head);
    expect(ids().map((i) => i.split('/')[0])).toEqual(
      [...asc.map((i) => i.split('/')[0]!)].sort((a, b) => b.localeCompare(a)),
    );
    const want = ids()[0]!;
    fireEvent.click(screen.getAllByRole('row')[1]!);
    expect(useStore.getState().selection).toEqual({ kind: 'task', key: want });
  });
});

describe('CSV', () => {
  const config = {
    trackers: { jira: 'https://j.example/{key}' },
    prs: { byRepo: {}, default: 'https://g.example/pull/{number}' },
  };

  it('AC6 header row, one row per task, and hostile titles round-trip', () => {
    const tricky: TaskSummary = {
      ...tasksFixture[0]!,
      title: 'a, "b"\nc',
      external: 'jira:ABC-1',
      pr: 7,
    };
    const tasks = [tricky, ...tasksFixture.slice(1, 3)];
    const rows = buildRows(useStore.getState(), tasks, config, new Date(FIXTURE_NOW));
    const parsed = parseCsv(csvOf(rows));
    expect(parsed[0]).toEqual([
      'repo',
      'id',
      'slug',
      'title',
      'state',
      'workflow',
      'owner',
      'ticket',
      'ticketUrl',
      'pr',
      'prUrl',
      'rounds',
      'openFindings',
      'timeInState',
      'updated',
      'waitingOn',
    ]);
    expect(parsed).toHaveLength(tasks.length + 1);
    expect(parsed[1]![3]).toBe('a, "b"\nc');
    expect(parsed[1]!.slice(7, 11)).toEqual([
      'ABC-1',
      'https://j.example/ABC-1',
      '7',
      'https://g.example/pull/7',
    ]);
    expect(Number(parsed[1]![13])).toBeGreaterThanOrEqual(0);
    expect(parsed[1]![14]).toMatch(/Z$/);
  });

  it('AC1-AC3 neutralises formula triggers in text cells only', () => {
    const mk = (over: Partial<TaskSummary>) =>
      buildRows(
        useStore.getState(),
        [{ ...tasksFixture[0]!, ...over }],
        config,
        new Date(FIXTURE_NOW),
      );
    const title = '=HYPERLINK("http://x","y")';
    expect(parseCsv(csvOf(mk({ title })))[1]![3]).toBe(`'${title}`);
    for (const t of ['+1', '-1', '@x', '\tx', '\rx']) {
      const p = parseCsv(csvOf(mk({ title: t, slug: t, external: `jira:${t}` })))[1]!;
      expect(p[3]).toBe(`'${t}`);
      expect(p[2]).toBe(`'${t}`);
      expect(p[7]).toBe(`'${t}`);
    }
    for (const t of ['a=b', 'a+b', 'x-1', '']) {
      expect(parseCsv(csvOf(mk({ title: t })))[1]![3]).toBe(t);
    }
  });

  it('AC4 negative numbers are not prefixed', () => {
    const rows = buildRows(useStore.getState(), [tasksFixture[0]!], config, new Date(FIXTURE_NOW));
    rows[0]!.values.rounds = -1;
    rows[0]!.values.openFindings = -2;
    rows[0]!.values.timeInState = -3;
    const p = parseCsv(csvOf(rows))[1]!;
    expect(p.slice(11, 14)).toEqual(['-1', '-2', '-3']);
  });

  it('AC6 filenames follow the pattern', () => {
    const d = new Date(2026, 10, 30, 9, 5);
    expect(csvFilename(d)).toBe('rig-ui-tasks-20261130-0905.csv');
    expect(csvFilename(d, 'Waiting on Review!')).toBe('rig-ui-waiting-on-review-20261130-0905.csv');
  });

  it('AC6 downloads through a Blob and revokes the object URL after the click', () => {
    const order: string[] = [];
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn(() => void order.push('revoke'));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      order.push(`click:${this.download}`);
    });
    downloadCsv('f.csv', 'a,b');
    expect(click).toHaveBeenCalled();
    expect(order).toEqual(['click:f.csv', 'revoke']);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it('AC6 the Export CSV button downloads the visible tasks', () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => (blobs.push(b as Blob), 'blob:y'));
    URL.revokeObjectURL = vi.fn();
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    useStore.getState().setFilters({ repos: ['rig-ui'] });
    render(<TasksPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(names[0]).toMatch(/^rig-ui-tasks-\d{8}-\d{4}\.csv$/);
    expect(blobs).toHaveLength(1);
  });
});
