import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client';
import type { FeedItem, Team } from '../../api/types';
import { usePrefersReducedMotion } from '../../theme';
import { groupMoves, summarise, type PlacedMove } from './changes';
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

// Marks keep their feed item, so a filter change can leave out what it no longer covers.
interface Pulse {
  id: string;
  item: FeedItem;
  until: number;
}

interface TeamRead {
  open: boolean;
  done: boolean;
}

// A failed read is silent; the next batch tries again.
function readTeams(read: TeamRead, keep: (teams: Team[]) => void) {
  if (read.open) return;
  read.open = true;
  api.getTeams().then(
    (list) => {
      read.open = false;
      read.done = true;
      keep(list.items);
    },
    () => {
      read.open = false;
    },
  );
}

export function RingStrips({ flow, filters, setFilters }: SectionProps) {
  const strips = buildStrips(flow.strips, filters);
  const held = useHeldOrder(strips, (strip) => strip.key, flow.epoch);
  const [all, setAll] = useState(false);
  const { paused, setPaused, still } = useMotion();
  const reduced = usePrefersReducedMotion();
  const [latest, setLatest] = useState<{ items: FeedItem[]; at: number } | null>(null);
  const [moves, setMoves] = useState<ReadonlyMap<FeedItem, PlacedMove>>(new Map());
  /** One entry per ring and filterable origin, so a busy HQ does not grow it. */
  const [recent, setRecent] = useState<ReadonlyMap<string, Pulse>>(new Map());
  const [teams, setTeams] = useState<Team[]>([]);
  const teamRead = useRef<TeamRead>({ open: false, done: false });
  /** Numbers the drawn batches, so a repeated move sends a new dot. */
  const [batch, setBatch] = useState(0);

  // The stream outlives renders, so its callbacks read the newest values here.
  const now = useRef({ flow, strips, still, teams });
  useEffect(() => {
    now.current = { flow, strips, still, teams };
  });

  const team = flow.shown.team;
  useEffect(() => {
    // Without the team's repositories nothing is drawn; the numbers still refresh.
    if (team) readTeams(teamRead.current, setTeams);
  }, [team]);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const onBatch = ({ items, hidden }: LiveBatch) => {
      const { flow, strips, still, teams } = now.current;
      flow.refresh('live');
      if (flow.shown.team && !teamRead.current.done) readTeams(teamRead.current, setTeams);
      const repos = teams.find((t) => t.name === flow.shown.team)?.repos;
      const covered = items.filter(
        (item) => item.event.kind === 'transition' && inScope(item, flow.shown, repos),
      );
      if (covered.length) setLatest({ items: covered, at: Date.now() });
      if (hidden || still) return;
      const place = placer(strips);
      const placed = new Map<FeedItem, PlacedMove>();
      const until = Date.now() + RECENT_MS;
      const touched: [string, Pulse][] = [];
      for (const item of covered) {
        const move = place(item);
        if (!move) continue;
        placed.set(item, move);
        for (const ring of [move.from, move.to]) {
          const id = ringId(move.strip, ring);
          const origin = JSON.stringify([id, item.repo, item.developer, item.workflow]);
          touched.push([origin, { id, item, until }]);
        }
      }
      setMoves(placed);
      setBatch((n) => n + 1);
      setRecent((old) => new Map([...old, ...touched]));
    };
    return openLive({
      windowMs: BATCH_MS,
      onBatch,
      onReconnect: () => now.current.flow.refresh('live'),
    });
  }, []);

  // Dots last one batch window.
  useEffect(() => {
    if (!moves.size) return;
    const timer = setTimeout(() => setMoves(new Map()), BATCH_MS);
    return () => clearTimeout(timer);
  }, [moves]);

  useEffect(() => {
    if (!recent.size) return;
    const timer = setTimeout(
      () => setRecent((old) => new Map([...old].filter(([, p]) => p.until > Date.now()))),
      Math.min(...[...recent.values()].map((p) => p.until)) - Date.now(),
    );
    return () => clearTimeout(timer);
  }, [recent]);

  const thresholds = flow.page?.thresholds;
  if (!thresholds) return null;
  const visible = all ? held : held.slice(0, STRIPS_SHOWN);
  const repos = teams.find((t) => t.name === flow.shown.team)?.repos;
  const covers = (item: FeedItem) => inScope(item, flow.shown, repos);
  const drawn = groupMoves([...moves.keys()].filter(covers), (item) => moves.get(item) ?? null);
  const pulses = new Set([...recent.values()].filter((p) => covers(p.item)).map((p) => p.id));
  const text = latest && summarise(latest.items.filter(covers), labelFor(strips));
  const choose = (strip: StripModel, states: string[] | null) =>
    setFilters({ ...filters, workflow: states ? strip.key : undefined, states: states ?? [] });

  return (
    <div className="rs">
      {visible.map((strip) => (
        <Strip
          key={strip.key}
          strip={strip}
          thresholds={thresholds}
          batch={batch}
          chosen={filters.workflow === strip.key ? filters.states : []}
          moves={still ? [] : drawn.moves.filter((move) => move.strip === strip.key)}
          pulsing={(ring) => !still && pulses.has(ringId(strip.key, ring))}
          onChoose={(states) => choose(strip, states)}
        />
      ))}
      {held.length > visible.length && (
        <button type="button" onClick={() => setAll(true)}>
          {`Show ${held.length - visible.length} more`}
        </button>
      )}
      <LatestChange
        text={text}
        at={text ? latest.at : null}
        paused={paused}
        onPausedChange={setPaused}
        reduced={reduced}
      />
    </div>
  );
}
