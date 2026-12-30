import { useEffect, useState } from 'react';
import { ApiError, api, type CostQuery, type FlowQuery } from '../../api/client';
import type { CostMetrics } from '../../api/types';
import { formatAmount, formatCost } from '../../lib/money';
import { costLine } from '../cost/line';
import { DEBOUNCE_MS } from './query';

type Group = NonNullable<CostQuery['group_by']>;

const GROUP_NAMES: Record<Group, string> = {
  repo: 'Repo',
  model: 'Model',
  agent_type: 'Agent type',
};

function totalLine(answer: CostMetrics) {
  // This answer has no lines, so costLine always adds "agents only".
  const line = costLine({ ...answer, lines: [] });
  return answer.agentsOnly === true ? line : line.replace(/, agents only$/, '');
}

/** `hidden`: the caller may not see costs, or this rig-hq has no cost route. */
type Loaded = { answer: CostMetrics; group: Group } | 'hidden' | 'failed';

function groupCost({ cost, complete }: CostMetrics['groups'][number]) {
  if (!cost) return 'not priced';
  if (complete) return formatCost(cost);
  // Under a cent has no amount that "at least" could honestly name.
  if (cost.low > 0 && cost.low < 10_000) return 'partly priced';
  return `at least ${formatAmount(cost.low)}`;
}

function CostTable({ answer, group }: { answer: CostMetrics; group: Group }) {
  return (
    <div className="metrics-cost-scroll">
      <table data-testid="cost-table">
        <thead>
          <tr>
            <th>{GROUP_NAMES[group]}</th>
            <th>Tokens</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {answer.groups.map((g) => (
            <tr key={g.key}>
              <td>{g.key || 'Not recorded'}</td>
              <td>{g.tokens.total.toLocaleString('en-US')}</td>
              <td>{groupCost(g)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ClosedTasks({ total, withoutUsage }: CostMetrics['closedTasks']) {
  if (total === 0) return null;
  const tasks = total === 1 ? 'task has' : 'tasks have';
  return (
    <p>
      {withoutUsage} of {total} closed {tasks} no usage
    </p>
  );
}

/** The cost of the flow metrics' period and filters, asked for and failing on its own. */
export function MetricsCost({ query }: { query: FlowQuery }) {
  const [group, setGroup] = useState<Group>('model');
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let current = true;
    const { from, to, team, repo, developer } = query;
    const timer = setTimeout(() => {
      api.getCostMetrics({ from, to, team, repo, developer, group_by: group }).then(
        (answer) => {
          // A 200 of some other shape must not take the panel down.
          const cost = answer.total && answer.closedTasks && Array.isArray(answer.groups);
          if (current) setLoaded(cost ? { answer, group } : 'failed');
        },
        (e: unknown) => {
          const hidden = e instanceof ApiError && (e.status === 403 || e.status === 404);
          if (current) setLoaded(hidden ? 'hidden' : 'failed');
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, group]);

  if (loaded === null || loaded === 'hidden') return null;
  return (
    <section className="metrics-cost" data-testid="metrics-cost">
      <div className="metrics-card" data-testid="card-Cost">
        <h3>Cost</h3>
        {loaded === 'failed' ? (
          <p>Cost unavailable</p>
        ) : (
          <>
            <p>{totalLine(loaded.answer)}</p>
            <ClosedTasks {...loaded.answer.closedTasks} />
          </>
        )}
      </div>
      <label>
        Cost by
        <select value={group} onChange={(e) => setGroup(e.target.value as Group)}>
          {Object.entries(GROUP_NAMES).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {loaded !== 'failed' && loaded.answer.groups.length > 0 && (
        <CostTable answer={loaded.answer} group={loaded.group} />
      )}
    </section>
  );
}
