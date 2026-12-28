import { useState } from 'react';

/** Keeps the first order seen in an epoch: items update in place and new ones join at the end. */
export function useHeldOrder<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  epoch: number,
): T[] {
  const byKey = new Map(items.map((item) => [keyOf(item), item]));
  const [held, setHeld] = useState(() => ({ epoch, keys: [...byKey.keys()] }));
  const kept = held.epoch === epoch ? held.keys.filter((key) => byKey.has(key)) : [];
  const seen = new Set(kept);
  const keys = [...kept, ...[...byKey.keys()].filter((key) => !seen.has(key))];
  if (
    held.epoch !== epoch ||
    keys.length !== held.keys.length ||
    keys.some((key, i) => key !== held.keys[i])
  )
    setHeld({ epoch, keys });
  return keys.map((key) => byKey.get(key)!);
}
