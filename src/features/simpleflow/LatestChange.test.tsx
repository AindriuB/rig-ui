import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LatestChange, type LatestChangeProps } from './LatestChange';
import { useMotion } from './useMotion';

const show = (over: Partial<LatestChangeProps> = {}) =>
  render(
    <LatestChange
      text="1 change: 1 to Review"
      at={Date.parse('2026-12-28T10:00:00Z')}
      paused={false}
      onPausedChange={() => {}}
      reduced={false}
      {...over}
    />,
  );

const reduceMotion = (matches: boolean) =>
  vi.spyOn(window, 'matchMedia').mockReturnValue({
    matches,
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as MediaQueryList);

afterEach(() => vi.restoreAllMocks());

describe('LatestChange', () => {
  it('offers Pause as a pressed-state button', async () => {
    const onPausedChange = vi.fn();
    const view = show({ onPausedChange });
    const button = screen.getByRole('button', { name: 'Pause', pressed: false });
    await userEvent.click(button);
    expect(onPausedChange).toHaveBeenLastCalledWith(true);
    view.unmount();
    show({ paused: true, onPausedChange });
    await userEvent.click(screen.getByRole('button', { name: 'Pause', pressed: true }));
    expect(onPausedChange).toHaveBeenLastCalledWith(false);
  });

  it('says motion is off instead of offering Pause under reduced motion', () => {
    show({ reduced: true });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/motion is off/i)).toBeInTheDocument();
    expect(screen.getByText(/1 change: 1 to Review/)).toBeInTheDocument();
  });

  it('is not a live region', () => {
    const { container } = show();
    expect(
      container.querySelector('[aria-live], [role=status], [role=log], [role=alert], output'),
    ).toBeNull();
    expect(container.querySelector('time')).toHaveAttribute('datetime', '2026-12-28T10:00:00.000Z');
  });

  it('puts a space between the sentence and its time', () => {
    const { container } = show();
    expect(container.querySelector('p')?.textContent).toMatch(/1 to Review \S/);
  });

  it('says that no change has arrived before the first batch', () => {
    const { container } = show({ text: null, at: null });
    expect(screen.getByText(/no change has arrived since this page opened/i)).toBeInTheDocument();
    expect(container.querySelector('time')).toBeNull();
  });
});

describe('useMotion', () => {
  it('is still while paused', () => {
    reduceMotion(false);
    const { result } = renderHook(() => useMotion());
    expect(result.current.still).toBe(false);
    act(() => result.current.setPaused(true));
    expect(result.current).toMatchObject({ paused: true, still: true });
  });

  it('is still under reduced motion without being paused', () => {
    reduceMotion(true);
    const { result } = renderHook(() => useMotion());
    expect(result.current).toMatchObject({ paused: false, still: true });
  });
});
