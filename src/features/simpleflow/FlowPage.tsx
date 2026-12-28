import { dashboardPath } from '../../shell/home';
import { useTheme } from '../../theme';
import { Mark } from '../../ui';
import { Headline } from './Headline';
import { NeedsNewerHq, RetryNotice } from './PageStates';
import { RingStrips } from './RingStrips';
import { Sections } from './Sections';
import { flowHref, parseFilters, useUrlFilters } from './url';
import { useFlow } from './useFlow';
import './simpleflow.css';

const everything = { repos: [], developers: [], states: [] };

export function FlowPage() {
  useTheme();
  const [filters, setFilters] = useUrlFilters(parseFilters, flowHref);
  const flow = useFlow(filters);
  const { page, phase } = flow;
  const href = flowHref(filters);
  const retry = () => flow.refresh('reader');
  const time = page && new Date(page.asOf).toLocaleTimeString();
  const updating = flowHref(flow.shown) !== href;
  const scope = [...new URLSearchParams(href.split('?')[1])];
  return (
    <main className="sf">
      <div className="sf-wrap">
        <nav className="sf-nav">
          <Mark />
          <a href={dashboardPath + href.slice('/flow'.length)}>Detailed view</a>
          <button type="button" onClick={retry}>
            Refresh
          </button>
        </nav>
        <h1>Flow</h1>
        <div className="sf-scope">
          {scope.map(([key, value], i) => (
            <span key={i}>
              {key} · {value}
            </span>
          ))}
          {scope.length > 0 && (
            <button type="button" onClick={() => setFilters(everything)}>
              Show everything
            </button>
          )}
          {time && <span className="sf-time">{`Data from ${time}`}</span>}
        </div>
        {flow.stale && (
          <RetryNotice
            message={`Couldn’t refresh. These numbers are old, from ${time}.`}
            onRetry={retry}
          />
        )}
        {phase === 'loading' && <p role="status">Loading…</p>}
        {phase === 'failed' && <RetryNotice message="Couldn’t load Flow." onRetry={retry} />}
        {phase === 'too-old' && <NeedsNewerHq version={flow.hqVersion} />}
        {updating && <p role="status">Updating…</p>}
        {/* Kept through a failed read, so RingStrips keeps Pause and the latest change. */}
        {phase !== 'too-old' && (
          <div aria-busy={updating}>
            <Headline flow={flow} filters={filters} setFilters={setFilters} />
            <RingStrips flow={flow} filters={filters} setFilters={setFilters} />
            <Sections flow={flow} filters={filters} setFilters={setFilters} />
          </div>
        )}
      </div>
    </main>
  );
}
