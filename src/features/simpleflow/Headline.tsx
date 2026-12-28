import type { SectionProps } from './useFlow';
import './sections.css';

export const tasks = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;
const is = (n: number) => (n === 1 ? 'is' : 'are');

export function Headline({ flow }: SectionProps) {
  if (!flow.page) return null;
  const { totals } = flow.page;
  const { yours, needsSomeone, stuck, onTrack, unassessed } = totals;
  // What the numbers cover: the filters they were read with.
  const { developers, repos, team, states, workflow } = flow.shown;
  const scope = [...developers, ...repos, team, ...states, workflow].filter(Boolean).join(', ');
  const waiting = yours
    ? `${tasks(yours)} ${yours === 1 ? 'needs' : 'need'} you`
    : `${scope ? 'nothing' : 'Nothing'} is waiting on you by name`;
  return (
    <header className="sf-headline">
      <h2>{scope ? `${scope}: ${waiting}` : waiting}</h2>
      {totals.open === 0 ? (
        <p>No open tasks are in this scope.</p>
      ) : (
        <ul>
          <li>
            {`${tasks(needsSomeone)} ${needsSomeone === 1 ? 'needs someone but names' : 'need someone but name'} nobody`}
          </li>
          <li>{`${tasks(stuck)} ${is(stuck)} stuck`}</li>
          <li>{`${tasks(onTrack)} ${is(onTrack)} on track`}</li>
          {unassessed > 0 && <li>{`${tasks(unassessed)} ${is(unassessed)} unassessed`}</li>}
        </ul>
      )}
      {unassessed * 2 > totals.open && (
        <p className="sf-notice">
          Most open tasks are unassessed. Assessments come from relays run with{' '}
          <code>--workflow-checks</code>.
        </p>
      )}
    </header>
  );
}
