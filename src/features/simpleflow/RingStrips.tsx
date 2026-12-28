import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client';
import type { Team } from '../../api/types';
import { usePrefersReducedMotion } from '../../theme';
import { groupMoves, summarise, type GroupedMove } from './changes';
import { BATCH_MS, RECENT_MS, STRIPS_SHOWN } from './constants';
import { useHeldOrder } from './heldOrder';
import { LatestChange } from './LatestChange';
import { openLive, type LiveBatch } from './live';
import { buildStrips, inScope, labelFor, placer, type StripModel } from './ringModel';
import { Strip } from './Strip';
import type { SectionProps } from './useFlow';
import { useMotion } from './useMotion';
import './rings.css';

const ringId = (strip: string, ring: string) => JSON.stringify([strip, ring]);

export function RingStrips({ flow, filters, setFilters }: SectionProps) {
  const strips = buildStrips(flow.strips);
  const held = useHeldOrder(strips, (strip) => strip.key, flow.epoch);
  const [all, setAll] = useState(false);
  const { paused, setPaused, still } = useMotion();
  const reduced = usePrefersReducedMotion();
  const [latest, setLatest] = useState<{ text: string | null; at: number | null }>({
    text: null,
    at: null,
  });
  const [moves, setMoves] = useState<GroupedMove[]>([]);
  /** When each pulsing ring stops. */
  const [recent, setRecent] = useState<ReadonlyMap<string, number>>(new Map());
  const [teams, setTeams] = useState<Team[]>([]);

  // The stream outlives renders, so its callbacks read the newest values here.
  const now = useRef({ flow, strips, still, teams });
  useEffect(() => {
    now.current = { flow, strips, still, teams };
  });

  const team = flow.shown.team;
  useEffect(() => {
    if (!team) return;
    // Without the team's repositories nothing is drawn; the numbers still refresh.
    api.getTeams().then(
      (list) => setTeams(list.items),
      () => {},
    );
  }, [team]);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const onBatch = ({ items, hidden }: LiveBatch) => {
      const { flow, strips, still, teams } = now.current;
      flow.refresh('live');
      const text = summarise(items, labelFor(strips));
      if (text) setLatest({ text, at: Date.now() });
      if (hidden || still) return;
      const repos = teams.find((t) => t.name === flow.shown.team)?.repos;
      const place = placer(strips);
      const drawn = groupMoves(items, (item) =>
        inScope(item, flow.shown, repos) ? place(item) : null,
      );
      setMoves(drawn.moves);
      const touched = [
        ...drawn.rings.map((r) => ringId(r.strip, r.ring)),
        ...drawn.moves.flatMap((m) => [ringId(m.strip, m.from), ringId(m.strip, m.to)]),
      ];
      const until = Date.now() + RECENT_MS;
      setRecent((old) => new Map([...old, ...touched.map((id) => [id, until] as const)]));
    };
    return openLive({
      windowMs: BATCH_MS,
      onBatch,
      onReconnect: () => now.current.flow.refresh('live'),
    });
  }, []);

  // Dots last one batch window.
  useEffect(() => {
    if (!moves.length) return;
    const timer = setTimeout(() => setMoves([]), BATCH_MS);
    return () => clearTimeout(timer);
  }, [moves]);

  useEffect(() => {
    if (!recent.size) return;
    const timer = setTimeout(
      () => setRecent((old) => new Map([...old].filter(([, until]) => until > Date.now()))),
      Math.min(...recent.values()) - Date.now(),
    );
    return () => clearTimeout(timer);
  }, [recent]);

  const thresholds = flow.page?.thresholds;
  if (!thresholds) return null;
  const visible = all ? held : held.slice(0, STRIPS_SHOWN);
  const choose = (strip: StripModel, states: string[] | null) =>
    setFilters({ ...filters, workflow: states ? strip.key : undefined, states: states ?? [] });

  return (
    <div className="rs">
      {visible.map((strip) => (
        <Strip
          key={strip.key}
          strip={strip}
          thresholds={thresholds}
          chosen={filters.workflow === strip.key ? filters.states : []}
          moves={still ? [] : moves.filter((move) => move.strip === strip.key)}
          pulsing={(ring) => !still && recent.has(ringId(strip.key, ring))}
          onChoose={(states) => choose(strip, states)}
        />
      ))}
      {held.length > visible.length && (
        <button type="button" onClick={() => setAll(true)}>
          {`Show ${held.length - visible.length} more`}
        </button>
      )}
      <LatestChange {...latest} paused={paused} onPausedChange={setPaused} reduced={reduced} />
    </div>
  );
}
