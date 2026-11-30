import type { FeedItem } from '../../api/types';
import { PrChip, TrackerChip } from '../../links';
import { useStore } from '../../state';
import { Avatar } from '../../ui';
import { describe, displayKind, itemKey, trackerRef, transitionPr } from './model';

const pad = (n: number) => String(n).padStart(2, '0');

export function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function EventRow({ item }: { item: FeedItem }) {
  const key = itemKey(item);
  const short = useStore((s) => (key ? s.tasks.get(key)?.short : undefined));
  const kind = displayKind(item);
  const pr = transitionPr(item.event);
  const ref = kind === 'tracker' && pr === undefined ? trackerRef(item) : null;
  const text = describe(item);
  const main = (
    <>
      <time className="ev-time mono" dateTime={item.event.time}>
        {formatClock(item.event.time)}
      </time>
      <span className="ev-kind">{kind}</span>
      <span className="ev-repo">{item.repo}</span>
      <span className="ev-task mono">{item.task ? (short ?? item.task) : ''}</span>
      <span className="ev-desc">{text}</span>
    </>
  );
  return (
    <li className="ev-row" data-kind={kind}>
      {key ? (
        <button type="button" className="ev-main" onClick={() => useStore.getState().openRun(key)}>
          {main}
        </button>
      ) : (
        <span className="ev-main">{main}</span>
      )}
      {pr !== undefined && <PrChip repo={item.repo} pr={pr as never} />}
      {ref && <TrackerChip external={ref} />}
      <Avatar subject={item.developer} />
      <span className="ev-subject">{item.developer}</span>
    </li>
  );
}
