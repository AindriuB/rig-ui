import { Queue } from './features/queue';
import { bootstrap, useStore } from './state';
import { Shell, useRouteSync } from './shell';

export default function App() {
  useRouteSync();
  const queueMode = useStore((s) => s.queueMode);
  const loadState = useStore((s) => s.loadState);
  const loadError = useStore((s) => s.loadError);
  const streamStatus = useStore((s) => s.streamStatus);

  if (loadState === 'loading') {
    return (
      <div className="shell-splash" role="status">
        Loading rig-hq data… stream {streamStatus}
      </div>
    );
  }
  if (loadState === 'error') {
    return (
      <div className="shell-splash" role="alert">
        <p>{loadError ?? 'Could not load data.'}</p>
        <button type="button" onClick={() => void bootstrap()}>
          Retry
        </button>
      </div>
    );
  }
  return queueMode ? <Queue mode={queueMode} /> : <Shell />;
}
