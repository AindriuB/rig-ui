import { render, screen, waitFor } from '@testing-library/react';
import { PrChip, TrackerChip, defaultLinkConfig, prUrl, trackerUrl, useLinkConfig } from '.';
import { loadLinkConfig } from './load';
import { resetLinkConfigCache } from './load';
import shipped from '../../public/rig-ui.config.json';
import type { LinkConfig } from './types';

const cfg: LinkConfig = {
  trackers: { jira: 'https://j.example/browse/{key}', evil: 'javascript:alert({key})' },
  prs: { byRepo: { 'o/r': 'https://github.com/o/r/pull/{number}' } },
};

afterEach(() => {
  resetLinkConfigCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubFetch(res: Partial<Response> | Error) {
  const f = vi.fn(() => (res instanceof Error ? Promise.reject(res) : Promise.resolve(res)));
  vi.stubGlobal('fetch', f);
  return f;
}

describe('trackerUrl', () => {
  it('AC1 builds url', () => {
    expect(trackerUrl('jira:PROJ-123', cfg)).toBe('https://j.example/browse/PROJ-123');
  });
  it('AC1 unknown tracker or null', () => {
    expect(trackerUrl('gh:1', cfg)).toBeNull();
    expect(trackerUrl(null, cfg)).toBeNull();
    expect(trackerUrl('nocolon', cfg)).toBeNull();
  });
  it('AC1 encodes key', () => {
    expect(trackerUrl('jira:a/b c', cfg)).toBe('https://j.example/browse/a%2Fb%20c');
  });
  it('AC3 rejects non-http', () => {
    expect(trackerUrl('evil:1', cfg)).toBeNull();
  });
});

describe('prUrl', () => {
  it('AC2 number forms', () => {
    const want = 'https://github.com/o/r/pull/42';
    expect(prUrl('o/r', 42, cfg)).toBe(want);
    expect(prUrl('o/r', '42', cfg)).toBe(want);
    expect(prUrl('o/r', { number: 42 }, cfg)).toBe(want);
  });
  it('AC2 url forms used as is', () => {
    expect(prUrl('x', 'https://h/p/1', cfg)).toBe('https://h/p/1');
    expect(prUrl('x', { url: 'https://h/p/2' }, cfg)).toBe('https://h/p/2');
  });
  it('AC2 no template returns null; default used', () => {
    expect(prUrl('other', 7, cfg)).toBeNull();
    expect(prUrl('other', 7, { prs: { byRepo: {}, default: 'https://d/{number}' } })).toBe(
      'https://d/7',
    );
    expect(prUrl('o/r', null, cfg)).toBeNull();
  });
  it('AC3 rejects non-http', () => {
    expect(prUrl('x', 'javascript:alert(1)', cfg)).toBeNull();
    expect(prUrl('x', { url: 'ftp://h/1' }, cfg)).toBeNull();
    expect(prUrl('r', 1, { prs: { byRepo: { r: 'javascript:{number}' } } })).toBeNull();
  });
});

describe('chips', () => {
  it('AC4 link with key and number', async () => {
    stubFetch({ ok: true, json: () => Promise.resolve(cfg) });
    render(
      <>
        <TrackerChip external="jira:PROJ-123" />
        <PrChip repo="o/r" pr={42} />
      </>,
    );
    const t = await screen.findByRole('link', { name: 'PROJ-123' });
    expect(t).toHaveAttribute('href', 'https://j.example/browse/PROJ-123');
    expect(t).toHaveAttribute('target', '_blank');
    expect(t).toHaveAttribute('rel', 'noopener noreferrer');
    const p = screen.getByRole('link', { name: '#42' });
    expect(p).toHaveAttribute('href', 'https://github.com/o/r/pull/42');
    expect(p).toHaveAttribute('rel', 'noopener noreferrer');
  });
  it('AC4 plain text when url null', async () => {
    stubFetch({ ok: false, status: 404 });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <>
        <TrackerChip external="jira:PROJ-1" />
        <PrChip repo="o/r" pr={5} />
      </>,
    );
    expect(await screen.findByText('PROJ-1')).toBeInTheDocument();
    expect(screen.getByText('#5')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('config loading', () => {
  function Probe() {
    const c = useLinkConfig();
    return <span data-testid="p">{Object.keys(c.trackers).join(',') || 'none'}</span>;
  }
  it('AC5 defaults then loaded', async () => {
    stubFetch({ ok: true, json: () => Promise.resolve(cfg) });
    render(<Probe />);
    expect(screen.getByTestId('p')).toHaveTextContent('none');
    await waitFor(() => expect(screen.getByTestId('p')).toHaveTextContent('jira'));
  });
  it('falls back once with a single warning on 404', async () => {
    const f = stubFetch({ ok: false, status: 404 });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadLinkConfig()).toEqual(defaultLinkConfig);
    await loadLinkConfig();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('falls back on bad JSON', async () => {
    stubFetch({ ok: true, json: () => Promise.reject(new SyntaxError('bad')) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadLinkConfig()).toEqual(defaultLinkConfig);
  });
  it('AC6 shipped config parses', () => {
    const raw: LinkConfig = shipped;
    expect(raw).toEqual({ trackers: {}, prs: { byRepo: {} } });
    expect(raw).toEqual(defaultLinkConfig);
  });
});
