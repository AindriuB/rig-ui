import { renderHook } from '@testing-library/react';
import { useHeldOrder } from './heldOrder';

type Item = { k: string; n: number };
const item = (k: string, n = 0): Item => ({ k, n });

it('holds the first order of an epoch, then re-sorts on a new one', () => {
  const view = renderHook(
    ({ items, epoch }) => useHeldOrder(items, (i) => i.k, epoch),
    { initialProps: { items: [item('a'), item('b'), item('c')], epoch: 0 } },
  );
  const keys = () => view.result.current.map((i) => i.k);

  view.rerender({ items: [item('d'), item('c', 1), item('a')], epoch: 0 });
  expect(keys()).toEqual(['a', 'c', 'd']);
  expect(view.result.current[1]!.n).toBe(1);

  // A key that left and came back joins at the end.
  view.rerender({ items: [item('b'), item('d'), item('c'), item('a')], epoch: 0 });
  expect(keys()).toEqual(['a', 'c', 'd', 'b']);

  view.rerender({ items: [item('d'), item('c'), item('b'), item('a')], epoch: 1 });
  expect(keys()).toEqual(['d', 'c', 'b', 'a']);
});
