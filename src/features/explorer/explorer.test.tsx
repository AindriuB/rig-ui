import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  developersFixture,
  FIXTURE_NOW,
  reposFixture,
  tasksFixture,
  teamsFixture,
} from '../../api/fixtures';
import { taskKey } from '../../api/types';
import { openCountByRepo, openCountByTeam, resetStore, useStore, wipCount } from '../../state';
import { ExplorerPanel } from '.';

vi.mock('../reports', () => ({
  SavedViewsSection: () => <div data-testid="saved-views-section" />,
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(FIXTURE_NOW));
  resetStore();
  useStore.setState({
    tasks: new Map(tasksFixture.map((t) => [taskKey(t.repo, t.id), t])),
    teams: teamsFixture,
    repos: [...reposFixture, { key: 'loose', teams: [], firstSeen: null, lastSeen: null }],
    developers: developersFixture,
  });
});
afterEach(() => vi.useRealTimers());

const row = (name: string) =>
  screen.getByText(name, { selector: '.explorer-label' }).closest('button') as HTMLElement;

describe('explorer', () => {
  it('AC1 renders teams by name with open counts, repos beneath, and Other repos', () => {
    render(<ExplorerPanel />);
    const s = useStore.getState();
    const teamCounts = openCountByTeam(s);
    const repoCounts = openCountByRepo(s);
    const names = screen.getAllByRole('button', { pressed: false }).map((b) => b.textContent ?? '');
    const iface = names.findIndex((n) => n.startsWith('interface'));
    const plat = names.findIndex((n) => n.startsWith('platform'));
    expect(iface).toBeGreaterThanOrEqual(0);
    expect(iface).toBeLessThan(plat);
    for (const [team, n] of teamCounts) expect(row(team)).toHaveTextContent(`${team}${n}`);
    for (const r of reposFixture) {
      expect(row(r.key)).toHaveTextContent(`${r.key}${repoCounts.get(r.key) ?? 0}`);
    }
    expect(screen.getByText('Other repos')).toBeInTheDocument();
    const other = screen.getByText('Other repos').closest('li')!;
    expect(within(other).getByText('loose')).toBeInTheDocument();
  });

  it('AC2 team click sets and clears filters.team; two repos both stay', () => {
    render(<ExplorerPanel />);
    fireEvent.click(row('platform'));
    expect(useStore.getState().filters.team).toBe('platform');
    expect(row('platform')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(row('platform'));
    expect(useStore.getState().filters.team).toBeUndefined();
    fireEvent.click(row('rig-ui'));
    fireEvent.click(row('rig-hq'));
    expect(useStore.getState().filters.repos).toEqual(['rig-ui', 'rig-hq']);
  });

  it('AC3 presence uses a 5 minute window against the clock; WIP matches wipCount', () => {
    useStore.setState({
      lastEventAt: new Map([
        ['ada', new Date(Date.parse(FIXTURE_NOW) - 4 * 60_000).toISOString()],
        ['ben', new Date(Date.parse(FIXTURE_NOW) - 6 * 60_000).toISOString()],
      ]),
    });
    render(<ExplorerPanel />);
    expect(within(row('ada')).getByTitle('active')).toBeInTheDocument();
    expect(within(row('ben')).getByTitle('last seen 6m ago')).toBeInTheDocument();
    const s = useStore.getState();
    for (const d of developersFixture) {
      expect(within(row(d.subject)).getByTitle('work in progress')).toHaveTextContent(
        String(wipCount(s, d.subject)),
      );
    }
    // 30 s tick re-evaluates: ada slips past the window
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(within(row('ada')).queryByTitle('active')).toBeNull();
  });

  it('AC3 sorts active developers first', () => {
    useStore.setState({
      lastEventAt: new Map([['dee', new Date(Date.parse(FIXTURE_NOW) - 60_000).toISOString()]]),
    });
    render(<ExplorerPanel />);
    const devs = new Set(developersFixture.map((d) => d.subject));
    const order = [...document.querySelectorAll('.explorer-label')]
      .map((e) => e.textContent ?? '')
      .filter((t) => devs.has(t));
    expect(order[0]).toBe('dee');
    expect(order.slice(1)).toEqual(order.slice(1).sort());
  });

  it('AC4 developer click toggles and combines with the repo filter', () => {
    render(<ExplorerPanel />);
    fireEvent.click(row('rig-ui'));
    fireEvent.click(row('cyd'));
    expect(useStore.getState().filters).toMatchObject({ repos: ['rig-ui'], developers: ['cyd'] });
    fireEvent.click(row('cyd'));
    expect(useStore.getState().filters).toMatchObject({ repos: ['rig-ui'], developers: [] });
  });

  it('AC5 Clear filters shows only with a filter and empties all', () => {
    render(<ExplorerPanel />);
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    fireEvent.click(row('platform'));
    fireEvent.click(row('rig-ui'));
    fireEvent.click(row('cyd'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(useStore.getState().filters).toEqual({ repos: [], developers: [], states: [] });
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('AC6 renders the SavedViewsSection under its heading', () => {
    render(<ExplorerPanel />);
    expect(screen.getByRole('heading', { name: 'Saved views' })).toBeInTheDocument();
    expect(screen.getByTestId('saved-views-section')).toBeInTheDocument();
  });

  it('collapses a team to hide its repos', () => {
    render(<ExplorerPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse interface' }));
    expect(screen.queryByText('rig-ui', { selector: '.explorer-label' })).toBeNull();
  });

  it('every row is a button reachable by keyboard', () => {
    render(<ExplorerPanel />);
    for (const name of ['platform', 'rig', 'ada']) {
      const b = row(name);
      expect(b.tagName).toBe('BUTTON');
      expect(b).not.toHaveAttribute('tabindex', '-1');
    }
  });

  it('hover on developer, repo and team rows sets focus; leave clears; click still filters', () => {
    render(<ExplorerPanel />);
    const subject = developersFixture[0]!.subject;
    const repo = reposFixture[0]!.key;
    const team = teamsFixture[0]!.name;
    fireEvent.mouseEnter(row(subject));
    expect(useStore.getState().focus).toEqual({ kind: 'developer', subject });
    fireEvent.mouseLeave(row(subject));
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
    fireEvent.mouseEnter(row(repo));
    expect(useStore.getState().focus).toEqual({ kind: 'repo', key: repo });
    fireEvent.mouseLeave(row(repo));
    fireEvent.mouseEnter(row(team));
    expect(useStore.getState().focus).toEqual({ kind: 'team', name: team });
    fireEvent.mouseLeave(row(team));
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
    fireEvent.click(row(team));
    expect(useStore.getState().filters.team).toBe(team);
  });

  it('shows no data-focus or "here" text without focus', () => {
    const { container } = render(<ExplorerPanel />);
    expect(container.querySelector('[data-focus]')).toBeNull();
    expect(screen.queryByText(/ here$/)).toBeNull();
  });

  it('another focus lights rows with lit tasks, shows N here, dims the rest', () => {
    const t = tasksFixture[0]!;
    const dev = t.developers[0]!;
    useStore.setState({ focus: { kind: 'task', key: taskKey(t.repo, t.id) } });
    render(<ExplorerPanel />);
    expect(row(dev)).toHaveAttribute('data-focus', 'lit');
    expect(row(dev)).toHaveTextContent('1 here');
    expect(row(t.repo)).toHaveAttribute('data-focus', 'lit');
    expect(row(t.repo)).toHaveTextContent('1 here');
    const other = reposFixture.find((r) => r.key !== t.repo)!.key;
    expect(row(other)).toHaveAttribute('data-focus', 'dim');
    expect(row(other)).not.toHaveTextContent('here');
  });

  it('own-kind focus (hovering a row) does not light or dim rows', () => {
    const subject = developersFixture[0]!.subject;
    render(<ExplorerPanel />);
    fireEvent.mouseEnter(row(subject));
    expect(document.querySelector('[data-focus]')).toBeNull();
  });
});
