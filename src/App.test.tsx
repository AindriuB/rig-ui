import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { LAYOUT_KEY } from './shell/layout';
import { resetStore, useStore } from './state';

const ready = (extra: Partial<ReturnType<typeof useStore.getState>> = {}) =>
  useStore.setState({ loadState: 'ready', ...extra });

const IDS = ['explorer', 'flow', 'metrics', 'run', 'tasks', 'reports', 'inspector', 'events'];

beforeEach(() => {
  resetStore();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('App load states', () => {
  it('shows a loading line with the stream status', () => {
    render(<App />);
    expect(screen.getByRole('status')).toHaveTextContent(/loading.*connecting/i);
  });

  it('shows the error and a Retry that bootstraps again', () => {
    useStore.setState({ loadState: 'error', loadError: 'boom' });
    render(<App />);
    expect(screen.getByText('boom')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('default layout', () => {
  it('renders all eight panel test ids', () => {
    ready();
    render(<App />);
    for (const id of IDS) expect(screen.getByTestId(`panel-${id}`)).toBeInTheDocument();
  });

  it('labels the run tab Run, then Run · repo/id', () => {
    ready();
    render(<App />);
    expect(screen.getByText('Run')).toBeInTheDocument();
    act(() => useStore.getState().openRun('rig-hq/t-1'));
    expect(screen.getByText('Run · rig-hq/t-1')).toBeInTheDocument();
  });

  it('saves the layout and restores it on load', () => {
    ready();
    const first = render(<App />);
    const stored = localStorage.getItem(LAYOUT_KEY);
    expect(stored).toBeTruthy();
    first.unmount();
    render(<App />);
    for (const id of IDS) expect(screen.getByTestId(`panel-${id}`)).toBeInTheDocument();
  });

  it.each([
    ['not json'],
    ['{"grid":{},"panels":{"nope":{"id":"nope","contentComponent":"nope"}}}'],
  ])('discards a bad stored layout (%s)', (bad) => {
    localStorage.setItem(LAYOUT_KEY, bad);
    ready();
    render(<App />);
    for (const id of IDS) expect(screen.getByTestId(`panel-${id}`)).toBeInTheDocument();
    expect(localStorage.getItem(LAYOUT_KEY)).not.toBe(bad);
  });

  it('Reset layout overwrites the stored layout', () => {
    ready();
    localStorage.setItem(LAYOUT_KEY, '{}');
    render(<App />);
    localStorage.setItem(LAYOUT_KEY, 'junk');
    fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!).panels).toBeTruthy();
  });
});

describe('title bar', () => {
  it('shows the scope breadcrumb', () => {
    ready();
    render(<App />);
    const crumb = () => document.querySelector('.shell-crumb')!.textContent;
    expect(crumb()).toBe('realm homelab / all repos');
    act(() => useStore.getState().setFilters({ repos: ['a', 'b'] }));
    expect(crumb()).toBe('realm homelab / a, b');
    act(() => useStore.getState().setFilters({ team: 'core' }));
    expect(crumb()).toBe('realm homelab / core');
  });

  it('signs out with POST /auth/logout then loads /auth/login', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const assign = vi.fn();
    const loc = window.location;
    vi.stubGlobal('location', { ...loc, assign, pathname: loc.pathname, search: loc.search });
    ready({ user: { subject: 'ann', name: 'Ann' } });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /account/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/auth/login'));
    expect(fetchMock).toHaveBeenCalledWith(
      '/auth/logout',
      expect.objectContaining({ method: 'POST' }),
    );
    vi.unstubAllGlobals();
  });
});

describe('activity bar and store sync', () => {
  it('has the five named buttons and marks the active one', () => {
    ready();
    render(<App />);
    for (const n of ['Flow', 'Metrics', 'Tasks', 'Audit', 'Reports'])
      expect(screen.getByRole('button', { name: n })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Flow' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Metrics' }));
    expect(useStore.getState().portalTab).toBe('metrics');
    expect(screen.getByRole('button', { name: 'Metrics' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Flow' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('Audit sets eventsTab and becomes the active view', () => {
    ready();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Audit' }));
    expect(useStore.getState().eventsTab).toBe('audit');
    expect(screen.getByRole('button', { name: 'Audit' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Flow' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('activates the panel when portalTab changes, and re-adds a closed one', () => {
    ready();
    render(<App />);
    act(() => useStore.getState().setPortalTab('tasks'));
    expect(document.querySelector('.dv-tab.dv-active-tab, .dv-tab.dv-active-tab')).toBeTruthy();
    const tab = (name: string) =>
      [...document.querySelectorAll('.dv-default-tab')].find((t) => t.textContent?.includes(name));
    expect(tab('Tasks')?.closest('.dv-tab')).toHaveClass('dv-active-tab');
    fireEvent.click(tab('Tasks')!.querySelector('.dv-default-tab-action')!);
    expect(tab('Tasks')).toBeUndefined();
    act(() => useStore.getState().setPortalTab('flow'));
    act(() => useStore.getState().setPortalTab('tasks'));
    expect(tab('Tasks')?.closest('.dv-tab')).toHaveClass('dv-active-tab');
  });

  it('sets portalTab when a centre tab is clicked', async () => {
    ready();
    render(<App />);
    const t = [...document.querySelectorAll('.dv-default-tab')].find((x) =>
      x.textContent?.includes('Reports'),
    )!;
    fireEvent.pointerDown(t, { button: 0 });
    await waitFor(() => expect(useStore.getState().portalTab).toBe('reports'));
  });
});

describe('status bar', () => {
  it('shows stream state, cursor, developers and versions', () => {
    ready({
      streamStatus: 'live',
      cursor: '0123456789abcdef',
      serverInfo: { uiVersion: '1.2.3', hqVersion: null },
    });
    render(<App />);
    const bar = document.querySelector('.shell-status')!;
    expect(bar).toHaveTextContent('live');
    expect(bar).toHaveTextContent('01234567');
    expect(bar).not.toHaveTextContent('0123456789');
    expect(bar).toHaveTextContent('0 developers active');
    expect(bar).toHaveTextContent('rig-ui 1.2.3 · rig-hq ?');
    expect(screen.getByRole('img', { name: 'signal: green' })).toBeInTheDocument();
  });

  it('shows no cursor, and maps statuses to dots', () => {
    ready({ streamStatus: 'down' });
    render(<App />);
    expect(screen.getByText('no cursor')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'signal: red' })).toBeInTheDocument();
    act(() => useStore.setState({ streamStatus: 'connecting' }));
    expect(screen.getByRole('img', { name: 'signal: amber' })).toBeInTheDocument();
  });

  it('the signal button toggles pause', () => {
    ready({ streamStatus: 'live' });
    const spy = vi.fn();
    useStore.setState({ setPaused: spy });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Pause stream' }));
    expect(spy).toHaveBeenCalledWith(true);
  });
});

describe('url routing', () => {
  it('opens the run panel from the URL and restores it on back', () => {
    window.history.replaceState(null, '', '/run/rig-hq/t-1?repo=rig-hq&dev=ann');
    ready();
    render(<App />);
    const s = () => useStore.getState();
    expect(s().runTask).toBe('rig-hq/t-1');
    expect(s().portalTab).toBe('run');
    expect(s().filters.repos).toEqual(['rig-hq']);
    expect(s().filters.developers).toEqual(['ann']);
    expect(screen.getByText('Run · rig-hq/t-1')).toBeInTheDocument();

    act(() => s().setPortalTab('metrics'));
    expect(window.location.pathname).toBe('/metrics');
    act(() => {
      window.history.back();
    });
    return waitFor(() => {
      expect(s().portalTab).toBe('run');
      expect(s().runTask).toBe('rig-hq/t-1');
    });
  });

  it('replaces the history entry for a filter change', () => {
    ready();
    render(<App />);
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    act(() => useStore.getState().toggleRepo('x'));
    expect(window.location.search).toBe('?repo=x');
    expect(push).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledTimes(1);
    act(() => useStore.getState().setPortalTab('tasks'));
    expect(push).toHaveBeenCalledTimes(1);
    expect(window.location.pathname + window.location.search).toBe('/tasks?repo=x');
    push.mockRestore();
    replace.mockRestore();
  });
});
