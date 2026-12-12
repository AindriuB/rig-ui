import { graphFor, sameWorkflow, workflowLabel } from '../../state/workflows';
import { useEffect, useState } from 'react';
import type { FeedItem } from '../../api/types';
import { PrChip, TrackerChip } from '../../links';
import { isFixLoop } from '../../lib/workflow';
import { useLit, useStore } from '../../state';
import { stateColour, useTheme } from '../../theme';
import { Avatar } from '../../ui';
import {
  describe,
  displayKind,
  itemKey,
  trackerRef,
  transitionPr,
  transitionStates,
} from './model';

const FLASH_MS = 1500;

/** True for about 1.5 s after the graph's token lands on this event. */
function useFlash(eventId: string): boolean {
  const landing = useStore((s) => s.landing);
  const hit = landing !== null && landing.eventId === eventId ? landing.at : null;
  const [off, setOff] = useState<number | null>(null);
  useEffect(() => {
    if (hit === null) return;
    const left = Math.max(0, FLASH_MS - (Date.now() - hit));
    const t = setTimeout(() => setOff(hit), left);
    return () => clearTimeout(t);
  }, [hit]);
  return hit !== null && off !== hit;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function EventRow({ item, live = false }: { item: FeedItem; live?: boolean }) {
  const key = itemKey(item);
  const short = useStore((s) => (key ? s.tasks.get(key)?.short : undefined));
  const kind = displayKind(item);
  const pr = transitionPr(item.event);
  const ref = kind === 'tracker' && pr === undefined ? trackerRef(item) : null;
  const text = describe(item);
  const { theme } = useTheme();
  const lit = useLit();
  const flash = useFlash(item.event.id);
  const states = kind === 'transition' ? transitionStates(item.event) : null;
  const workflow = useStore((s) => {
    const wfs = s.workflows;
    if (wfs === 'unavailable') return null;
    const ref = key ? s.tasks.get(key)?.workflow : undefined;
    const graph = graphFor(wfs, s.queueWorkflow);
    return ref && graph && sameWorkflow(graph, ref) ? graph : null;
  });
  const sentBack =
    states !== null && workflow !== null && isFixLoop(workflow, states.from, states.to);
  const focus = live && lit.active ? (lit.events.has(item.event.id) ? 'lit' : 'dim') : undefined;
  const swatch = (name: string) => (
    <span
      className="ev-swatch"
      aria-hidden="true"
      style={{ background: stateColour(name, theme) }}
    />
  );
  const main = (
    <>
      <time className="ev-time mono" dateTime={item.event.time}>
        {formatClock(item.event.time)}
      </time>
      <span className="ev-kind">{kind}</span>
      <span className="ev-repo">{item.repo}</span>
      <span className="ev-task mono">{item.task ? (short ?? item.task) : ''}</span>
      {states && swatch(states.from)}
      <span className="ev-desc">{text}</span>
      {sentBack && <span className="ev-tag">sent back</span>}
    </>
  );
  return (
    <li
      className={flash ? 'ev-row ev-flash' : 'ev-row'}
      data-kind={kind}
      data-focus={focus}
      onMouseEnter={
        live && states
          ? () => useStore.getState().setFocus({ kind: 'event', eventId: item.event.id })
          : undefined
      }
      onMouseLeave={
        live && states ? () => useStore.getState().setFocus({ kind: 'none' }) : undefined
      }
    >
      {key ? (
        <button type="button" className="ev-main" onClick={() => useStore.getState().openRun(key)}>
          {main}
        </button>
      ) : (
        <span className="ev-main">{main}</span>
      )}
      {states && !workflow && swatch(states.to)}
      {states && workflow && (
        <button
          type="button"
          className="ev-to"
          data-testid={`ev-to-${item.event.id}`}
          aria-label={`Select state ${states.to}`}
          onClick={() =>
            useStore
              .getState()
              .setSelection({ kind: 'state', workflow: workflowLabel(workflow), state: states.to })
          }
        >
          {swatch(states.to)}
        </button>
      )}
      {pr !== undefined && <PrChip repo={item.repo} pr={pr as never} />}
      {ref && <TrackerChip external={ref} />}
      <Avatar subject={item.developer} />
      <span className="ev-subject">{item.developer}</span>
    </li>
  );
}
