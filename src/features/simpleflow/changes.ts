import type { FeedItem } from '../../api/types';

export interface PlacedMove {
  strip: string;
  from: string;
  to: string;
  forward: boolean;
  label: string;
}
export type Place = (item: FeedItem) => PlacedMove | null;
export type GroupedMove = PlacedMove & { count: number };
export interface TouchedRing {
  strip: string;
  ring: string;
}
export interface GroupedMoves {
  moves: GroupedMove[];
  rings: TouchedRing[];
}

const MAX_NAMED = 3;

/** Moves grouped per strip and ring pair; moves inside one ring only mark it touched. */
export function groupMoves(items: readonly FeedItem[], place: Place): GroupedMoves {
  const moves = new Map<string, GroupedMove>();
  const rings = new Map<string, TouchedRing>();
  for (const item of items) {
    if (item.event.kind !== 'transition') continue;
    const move = place(item);
    if (!move) continue;
    const { strip, from, to } = move;
    if (from === to) {
      rings.set(JSON.stringify([strip, from]), { strip, ring: from });
      continue;
    }
    const key = JSON.stringify([strip, from, to]);
    const entry = moves.get(key);
    if (entry) entry.count++;
    else moves.set(key, { ...move, count: 1 });
  }
  return { moves: [...moves.values()], rings: [...rings.values()] };
}

/** One sentence about a batch's transitions, or null when it has none. */
export function summarise(
  items: readonly FeedItem[],
  labelOf: (state: string) => string | null,
): string | null {
  let total = 0;
  const counts = new Map<string, number>();
  for (const { event } of items) {
    if (event.kind !== 'transition') continue;
    total++;
    const label = labelOf(event.data.to);
    if (label !== null) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  if (total === 0) return null;
  const named = [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b));
  const parts = named.slice(0, MAX_NAMED).map(([label, n]) => `${n} to ${label}`);
  const rest = named.slice(MAX_NAMED).reduce((sum, [, n]) => sum + n, 0);
  if (rest) parts.push(`and ${rest} more`);
  const head = `${total} change${total === 1 ? '' : 's'}`;
  return parts.length ? `${head}: ${parts.join(', ')}` : head;
}
