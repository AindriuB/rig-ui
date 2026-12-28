import type { FlowPerson, FlowSnapshot } from '../../api/types';
import { Avatar } from '../../ui';
import { PEOPLE_SHOWN } from './constants';
import { tasks } from './Headline';
import { useHeldOrder } from './heldOrder';
import { useMore } from './NeedsYou';
import { STATUSES } from './status';
import { tasksHref, type PageFilters } from './url';
import type { SectionProps } from './useFlow';

function SplitBar({ person }: { person: FlowPerson }) {
  const parts = STATUSES.filter((s) => person[s.count] > 0);
  const words = parts.map((s) => `${person[s.count]} ${s.label.toLowerCase()}`).join(', ');
  const label = `${person.open} open: ${words}`;
  return (
    <span className="sf-bar" role="img" aria-label={label} title={label}>
      {parts.map((s) => (
        <span key={s.key} className={s.className} style={{ flexGrow: person[s.count] }} />
      ))}
    </span>
  );
}

export function People({
  page,
  shown,
  epoch,
  filters,
  setFilters,
}: {
  page: FlowSnapshot;
  shown: PageFilters;
  epoch: number;
} & Pick<SectionProps, 'filters' | 'setFilters'>) {
  const held = useHeldOrder(page.people, (p) => p.subject, epoch);
  const { rows, hidden, showAll, firstNew } = useMore(held, PEOPLE_SHOWN);
  const chosen = (subject: string) =>
    filters.developers.length === 1 && filters.developers[0] === subject;
  const choose = (subject: string) =>
    setFilters({ ...filters, developers: chosen(subject) ? [] : [subject] });
  if (!held.length) return null;
  return (
    <section>
      <h2>People</h2>
      <ul className="sf-list">
        {rows.map((person, i) => (
          <li key={person.subject}>
            <button
              type="button"
              ref={i === PEOPLE_SHOWN ? (el) => void (firstNew.current = el) : undefined}
              data-subject={person.subject}
              aria-pressed={chosen(person.subject)}
              onClick={() => choose(person.subject)}
            >
              <Avatar subject={person.subject} /> {person.subject}
            </button>
            <span>{`${person.open} open`}</span>
            <SplitBar person={person} />
            {person.waitingFor > 0 && (
              <a href={tasksHref({ ...shown, waitingOn: [person.subject] })}>
                {`${tasks(person.waitingFor)} ${person.waitingFor === 1 ? 'waits' : 'wait'} for them`}
              </a>
            )}
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" onClick={showAll}>
          {`Show ${hidden} more`}
        </button>
      )}
    </section>
  );
}
