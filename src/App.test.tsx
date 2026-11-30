import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { LAYOUT_KEY } from './shell/layout';
import { resetStore, useStore } from './state';

const ready = (extra: Partial<ReturnType<typeof useStore.getState>> = {}) =>
  useStore.setState({ loadState: 'ready', ...extra });

const IDS = ['explorer', 'flow', 'metrics', 'run', 'tasks', 'reports', 'inspector', 'events'];

const tab = (name: string) =>
  [...document.querySelectorAll('.dv-default-tab')].find((t) => t.textContent?.includes(name));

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

  it('saves the layout and restores a non-default layout on load', async () => {
    ready();
    const first = render(<App />);
    fireEvent.click(tab('Tasks')!.querySelector('.dv-default-tab-action')!);
    expect(tab('Tasks')).toBeUndefined();
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!).panels.tasks).toBeUndefined(),
    );
    first.unmount();
    render(<App />);
    expect(tab('Tasks')).toBeUndefined();
    expect(tab('Flow')).toBeDefined();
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

  it('Reset layout restores the default and overwrites the stored layout', () => {
    ready();
    render(<App />);
    fireEvent.click(tab('Tasks')!.querySelector('.dv-default-tab-action')!);
    expect(tab('Tasks')).toBeUndefined();
    localStorage.setItem(LAYOUT_KEY, 'junk');
    fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
    expect(tab('Tasks')).toBeDefined();
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!).panels.tasks).toBeDefined();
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

  it('signs out with a top-level form POST to /auth/logout and no fetch', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    ready({ user: { subject: 'ann', name: 'Ann' } });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /account/i }));
    const item = screen.getByRole('menuitem', { name: 'Sign out' });
    const form = item.closest('form')!;
    expect(form.getAttribute('method')?.toLowerCase()).toBe('post');
    expect(form.getAttribute('action')).toBe('/auth/logout');
    const submitted = vi.fn((e: Event) => e.preventDefault());
    form.addEventListener('submit', submitted);
    fireEvent.click(item);
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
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
