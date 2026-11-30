import { formatRoute, parseRoute, type RouteState } from './routes';

const base = (over: Partial<RouteState> = {}): RouteState => ({
  portalTab: 'flow',
  runTask: null,
  flowMode: 'combined',
  filters: { repos: [], developers: [], states: [] },
  ...over,
});

describe('routes', () => {
  it.each([
    ['/', base()],
    ['/metrics', base({ portalTab: 'metrics' })],
    ['/tasks', base({ portalTab: 'tasks' })],
    ['/reports', base({ portalTab: 'reports' })],
    ['/run/rig-hq/t-1', base({ portalTab: 'run', runTask: 'rig-hq/t-1' })],
  ])('round-trips %s', (url, state) => {
    expect(parseRoute(url)).toEqual({
      ...state,
      filters: { ...state.filters, team: undefined },
    });
    expect(formatRoute(parseRoute(url))).toBe(url);
  });

  it('round-trips every query key', () => {
    const url =
      '/metrics?team=core&repo=a&repo=b&dev=ann&dev=bob&state=planned&state=merged&mode=lanes';
    const r = parseRoute(url);
    expect(r.filters).toEqual({
      team: 'core',
      repos: ['a', 'b'],
      developers: ['ann', 'bob'],
      states: ['planned', 'merged'],
    });
    expect(r.flowMode).toBe('byDeveloper');
    expect(formatRoute(r)).toBe(url);
  });

  it('decodes both run segments', () => {
    expect(parseRoute('/run/a%2Fb/t-1').runTask).toBe('a/b/t-1');
    const r = parseRoute('/run/a%2Fb/t-1');
    expect(r.portalTab).toBe('run');
    expect(formatRoute(r)).toBe('/run/a%2Fb/t-1');
  });

  it('maps unknown paths and malformed run paths to /', () => {
    expect(parseRoute('/nope').portalTab).toBe('flow');
    expect(parseRoute('/run/only-repo').portalTab).toBe('flow');
    expect(parseRoute('/run/%E0/x').portalTab).toBe('flow');
    expect(parseRoute('/metrics/extra').portalTab).toBe('flow');
  });

  it('ignores unknown query keys and an unknown mode', () => {
    const r = parseRoute('/?foo=1&mode=weird');
    expect(r.flowMode).toBe('combined');
    expect(formatRoute(r)).toBe('/');
  });

  it('formats run without a task as /', () => {
    expect(formatRoute(base({ portalTab: 'run' }))).toBe('/');
  });
});
