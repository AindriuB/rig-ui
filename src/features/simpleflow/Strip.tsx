import { useEffect, useId, useRef, useState } from 'react';
import type { FlowSnapshot } from '../../api/types';
import type { GroupedMove } from './changes';
import { RING_MIN_PX } from './constants';
import { Dots } from './Dots';
import { Ring } from './Ring';
import { ringFigures, type StripModel } from './ringModel';

export interface StripProps {
  strip: StripModel;
  thresholds: FlowSnapshot['thresholds'];
  /** The chosen states of this strip; empty when it is not the chosen workflow. */
  chosen: string[];
  moves: GroupedMove[];
  /** The number of the batch the moves came in. */
  batch: number;
  pulsing: (ring: string) => boolean;
  onChoose: (states: string[] | null) => void;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

export function Strip(props: StripProps) {
  const { strip, thresholds, chosen, moves, batch, pulsing, onChoose } = props;
  const id = useId();
  const track = useRef<HTMLDivElement>(null);
  const [vertical, setVertical] = useState(false);
  const count = strip.rings.length;

  // The strip's own width decides, so a container query cannot: it cannot count the rings.
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setVertical(entry.contentRect.width < count * RING_MIN_PX);
    });
    if (track.current) observer.observe(track.current);
    return () => observer.disconnect();
  }, [count]);

  const choose = (states: string[]) => onChoose(same(states, chosen) ? null : states);

  return (
    <section className="rs-strip" aria-labelledby={id}>
      <h2 id={id}>{strip.title}</h2>
      {strip.observed && <p className="rs-basis">Based on activity so far</p>}
      <div className="rs-track" ref={track} data-layout={vertical ? 'column' : 'row'}>
        <ol className="rs-rings">
          {strip.rings.map((ring) => (
            <li key={ring.key}>
              <Ring
                {...ringFigures(strip.workflow, ring, thresholds)}
                ring={ring.key}
                label={ring.label}
                pressed={same(ring.states, chosen)}
                pulsing={pulsing(ring.key)}
                onChoose={() => choose(ring.states)}
              />
            </li>
          ))}
        </ol>
        <Dots moves={moves} batch={batch} rings={strip.rings.map((ring) => ring.key)} />
      </div>
      {strip.offPath.length > 0 && (
        <div className="rs-side" role="group" aria-labelledby={`${id}-side`}>
          <span id={`${id}-side`}>Off the main path</span>
          {strip.offPath.map((state) => (
            <button
              key={state.name}
              type="button"
              aria-label={`${state.name}, ${state.open}`}
              aria-pressed={same([state.name], chosen)}
              onClick={() => choose([state.name])}
            >
              {`${state.name} ${state.open}`}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
