import type { TaskCost } from '../../api/types';
import { formatAmount, formatCost } from '../../lib/money';

/** What a task's cost line says about an answer. */
export function costLine({ total, lines }: TaskCost): string {
  if (total.records === 0) return 'no usage recorded';
  const n = total.unpricedModels;
  const unpriced = `${n} ${n === 1 ? 'model' : 'models'} not priced`;
  if (!total.cost) return unpriced;
  const { low } = total.cost;
  // A priced part under one cent is left to the table.
  if (!total.complete && low > 0 && low < 10_000) return unpriced;
  const amount = total.complete
    ? formatCost(total.cost)
    : `at least ${formatAmount(low)}, ${unpriced},`;
  const agentsOnly = lines.every((l) => l.agent) ? ', agents only' : '';
  return `${amount} at API prices${agentsOnly}`;
}
