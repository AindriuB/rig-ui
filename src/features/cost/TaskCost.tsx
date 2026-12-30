import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api/client';
import type { PriceEntry, TaskCost as Answer } from '../../api/types';
import { formatCost } from '../../lib/money';
import { costLine } from './line';
import './cost.css';

interface Props {
  repo: string;
  id: string;
  ingestedAt: string;
}

/** `hidden`: the caller may not see costs, or this rig-hq has no cost route. */
type Loaded = Answer | 'hidden' | 'failed';

const isHttps = (url: string): boolean => {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
};

function Price({ from, source }: PriceEntry) {
  const label = `Prices from ${from}`;
  return (
    <p>
      {isHttps(source) ? (
        <a href={source} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ) : (
        label
      )}
    </p>
  );
}

function ByAgent({ answer }: { answer: Answer }) {
  return (
    <details className="cost-agents">
      <summary>Cost by agent</summary>
      <div className="cost-scroll">
        <table>
          <thead>
            <tr>
              <th>Agent</th>
              <th>Model</th>
              <th>Tokens</th>
              <th>Cost</th>
            </tr>
          </thead>
          <tbody>
            {answer.lines.map((line, i) => (
              <tr key={i}>
                <td>{line.agentType || line.agent || 'Main session'}</td>
                <td>{line.model}</td>
                <td>{line.tokens.total?.toLocaleString('en-US') ?? 'not recorded'}</td>
                <td>{line.cost ? formatCost(line.cost) : 'not priced'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {answer.prices.map((price, i) => (
        <Price key={i} {...price} />
      ))}
    </details>
  );
}

function Cost({ repo, id, ingestedAt }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let stale = false;
    api.getTaskCost(id, repo).then(
      (answer) => {
        // A 200 of some other shape must not take the task page down.
        const cost = answer.total && Array.isArray(answer.lines) && Array.isArray(answer.prices);
        if (!stale) setLoaded(cost ? answer : 'failed');
      },
      (e: unknown) => {
        const hidden = e instanceof ApiError && (e.status === 403 || e.status === 404);
        if (!stale) setLoaded(hidden ? 'hidden' : 'failed');
      },
    );
    return () => {
      stale = true;
    };
  }, [repo, id, ingestedAt]);

  if (loaded === null || loaded === 'hidden') return null;
  if (loaded === 'failed') return <p>Cost unavailable</p>;
  return (
    <>
      <p>{costLine(loaded)}</p>
      {loaded.lines.length > 0 && <ByAgent answer={loaded} />}
    </>
  );
}

/** Keyed by task, so no answer or refusal outlives the task it was read for. */
export function TaskCost(props: Props) {
  return <Cost key={`${props.repo}/${props.id}`} {...props} />;
}
