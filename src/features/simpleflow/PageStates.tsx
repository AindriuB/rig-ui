import { FLOW_HQ_VERSION } from './constants';

export function NeedsNewerHq({ version }: { version?: string }) {
  return (
    <p className="sf-notice" role="alert">
      This page needs rig-hq {FLOW_HQ_VERSION} or later.
      {version && ` rig-hq ${version} is in use.`}
    </p>
  );
}

/** A failed read or refresh, said in words with a way to try again. */
export function RetryNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <p className="sf-notice" role="alert">
      {message}{' '}
      <button type="button" onClick={onRetry}>
        Retry
      </button>
    </p>
  );
}
