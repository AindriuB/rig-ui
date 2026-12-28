import './latest.css';

export interface LatestChangeProps {
  text: string | null;
  /** When the described batch arrived, in epoch milliseconds. */
  at: number | null;
  paused: boolean;
  onPausedChange: (paused: boolean) => void;
  reduced: boolean;
}

/** Deliberately not a live region: a busy HQ would talk over a screen reader. */
export function LatestChange({ text, at, paused, onPausedChange, reduced }: LatestChangeProps) {
  return (
    <div className="latest-change">
      <p>
        {text ?? 'No change has arrived since this page opened.'}
        {at !== null && ' '}
        {at !== null && (
          <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleTimeString()}</time>
        )}
      </p>
      {reduced ? (
        <p className="latest-still">Motion is off because your device asks for reduced motion.</p>
      ) : (
        <button type="button" aria-pressed={paused} onClick={() => onPausedChange(!paused)}>
          Pause
        </button>
      )}
    </div>
  );
}
