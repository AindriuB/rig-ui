import { act, fireEvent, render, screen } from '@testing-library/react';
import { api, ApiError } from '../../api/client';
import { flowFixture } from '../../api/fixtures/flow';
import { FlowPage } from './FlowPage';

const down = new ApiError(503, 'X', 'down');

beforeEach(() => {
  window.history.replaceState(null, '', '/flow');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const getFlow = () =>
  vi.spyOn(api, 'getFlow').mockResolvedValue({ ...flowFixture, nextExpiry: null });
const dataTime = () => new Date(flowFixture.asOf).toLocaleTimeString();

it('names the rig-hq version needed, and the one in use, on a 404', async () => {
  vi.spyOn(api, 'getFlow').mockRejectedValue(new ApiError(404, 'NOT_FOUND', ''));
  vi.spyOn(api, 'getHqHealth').mockResolvedValue({ version: '0.9.3' });
  render(<FlowPage />);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('needs rig-hq 0.10.0 or later');
  expect(alert).toHaveTextContent('0.9.3');
  expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
});

it('offers Retry when the first read fails', async () => {
  const read = getFlow();
  read.mockRejectedValueOnce(down);
  render(<FlowPage />);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText(new RegExp(dataTime()))).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('always shows the data time, and marks it old after a failed refresh', async () => {
  const read = getFlow();
  render(<FlowPage />);
  expect(await screen.findByText(`Data from ${dataTime()}`)).toBeInTheDocument();
  read.mockRejectedValueOnce(down);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(`old, from ${dataTime()}`);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await act(async () => {});
  expect(screen.queryByRole('alert')).toBeNull();
});

it('has one h1, a link to the dashboard with the filters, and Show everything', async () => {
  window.history.replaceState(null, '', '/flow?repo=rig&dev=ada');
  const read = getFlow();
  render(<FlowPage />);
  await screen.findByText(`Data from ${dataTime()}`);
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  expect(screen.getByRole('link', { name: 'Detailed view' })).toHaveAttribute(
    'href',
    '/?repo=rig&dev=ada',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Show everything' }));
  expect(window.location.search).toBe('');
  await act(async () => {});
  expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ repo: [], developer: [] }));
  expect(screen.queryByRole('button', { name: 'Show everything' })).toBeNull();
});

it('marks the results as updating while they are for earlier filters', async () => {
  window.history.replaceState(null, '', '/flow?dev=ada');
  const read = getFlow();
  render(<FlowPage />);
  await screen.findByText(`Data from ${dataTime()}`);
  expect(screen.queryByText('Updating…')).toBeNull();
  read.mockImplementationOnce(() => new Promise(() => {}));
  fireEvent.click(screen.getByRole('button', { name: 'Show everything' }));
  expect(screen.getByText('Updating…')).toBeInTheDocument();
  // Outside the busy element, or a screen reader may hold the announcement back.
  const busy = document.querySelector('[aria-busy="true"]');
  expect(busy).not.toBeNull();
  expect(busy).not.toContainElement(screen.getByText('Updating…'));
});

it('keeps Pause and the latest change through a failed read', async () => {
  vi.useFakeTimers();
  let stream!: { onmessage: (m: { data: string }) => void };
  vi.stubGlobal(
    'EventSource',
    class {
      constructor() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        stream = this as unknown as typeof stream;
      }
      close() {}
    },
  );
  window.history.replaceState(null, '', '/flow?dev=ada');
  const read = getFlow();
  render(<FlowPage />);
  await act(async () => {});
  const item = {
    repo: 'rig-hq',
    developer: 'ada',
    workflow: { name: 'kit-loop', version: 7 },
    event: { kind: 'transition', data: { from: 'implementing', to: 'reviewed' } },
  };
  act(() => stream.onmessage({ data: JSON.stringify(item) }));
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  read.mockRejectedValueOnce(down);
  fireEvent.click(screen.getByRole('button', { name: 'Show everything' }));
  await act(async () => {});
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load Flow.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await act(async () => {});
  expect(screen.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText(/1 change: 1 to reviewed/)).toBeInTheDocument();
});
