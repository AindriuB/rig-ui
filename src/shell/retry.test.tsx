import { fireEvent, render, screen } from '@testing-library/react';
import App from '../App';
import { bootstrap, resetStore, useStore } from '../state';

vi.mock('../state', async (orig) => ({
  ...(await orig<typeof import('../state')>()),
  bootstrap: vi.fn(),
}));

describe('Retry', () => {
  it('calls bootstrap again', () => {
    resetStore();
    useStore.setState({ loadState: 'error', loadError: 'boom' });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(bootstrap).toHaveBeenCalledTimes(1);
  });
});
