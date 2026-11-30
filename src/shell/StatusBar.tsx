import { useNow } from '../lib/useNow';
import { activeDeveloperCount, useStore, type StreamStatus } from '../state';
import { SignalDots, type SignalColour } from '../ui';

const DOT: Record<StreamStatus, SignalColour> = {
  live: 'green',
  connecting: 'amber',
  paused: 'amber',
  down: 'red',
};

export function StatusBar() {
  const streamStatus = useStore((s) => s.streamStatus);
  const paused = useStore((s) => s.paused);
  const cursor = useStore((s) => s.cursor);
  const serverInfo = useStore((s) => s.serverInfo);
  const now = useNow(30000);
  const active = useStore((s) => activeDeveloperCount(s, now));
  return (
    <footer className="shell-status">
      <button
        type="button"
        className="shell-live"
        aria-label={paused ? 'Resume stream' : 'Pause stream'}
        onClick={() => useStore.getState().setPaused(!paused)}
      >
        <SignalDots active={DOT[streamStatus]} />
      </button>
      <span>{streamStatus}</span>
      <span className="mono">{cursor ? cursor.slice(0, 8) : 'no cursor'}</span>
      <span className="mono">{active} developers active</span>
      <span className="shell-status-right mono">
        rig-ui {serverInfo.uiVersion ?? '?'} · rig-hq {serverInfo.hqVersion ?? '?'}
      </span>
    </footer>
  );
}
