import type { RingFigures, Segment } from './ringModel';

function Donut({ segments }: { segments: Segment[] }) {
  const total = segments.reduce((sum, s) => sum + s.count, 0);
  return (
    <svg className="rs-donut" viewBox="0 0 48 48" aria-hidden="true">
      <circle className="rs-base" cx="24" cy="24" r="21" />
      {segments.map((segment, i) => {
        const before = segments.slice(0, i).reduce((sum, s) => sum + s.count, 0);
        return (
          <circle
            key={segment.key}
            className={segment.className}
            data-segment={segment.key}
            data-count={segment.count}
            cx="24"
            cy="24"
            r="21"
            pathLength={total}
            strokeDasharray={`${segment.count} ${total - segment.count}`}
            strokeDashoffset={-before}
          />
        );
      })}
    </svg>
  );
}

export interface RingProps extends RingFigures {
  ring: string;
  label: string;
  pressed: boolean;
  pulsing: boolean;
  onChoose: () => void;
}

export function Ring(props: RingProps) {
  const { ring, label, count, segments, note, pressed, pulsing, onChoose } = props;
  return (
    <button
      type="button"
      className="rs-ring"
      aria-label={[label, count, note].filter((part) => part !== null).join(', ')}
      aria-pressed={pressed}
      onClick={onChoose}
    >
      <span className="rs-circle">
        {pulsing && (
          <span className="rs-pulse" data-mark="pulse" data-ring={ring} aria-hidden="true" />
        )}
        <Donut segments={segments} />
        <span className="rs-count">{count}</span>
      </span>
      <span className="rs-text">
        <span className="rs-label">{label}</span>
        {note && <span className="rs-note">{note}</span>}
      </span>
    </button>
  );
}
