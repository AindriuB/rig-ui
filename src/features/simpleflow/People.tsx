import type { FlowPerson, FlowSnapshot } from '../../api/types';
import { Avatar } from '../../ui';
import { PEOPLE_SHOWN } from './constants';
import { tasks } from './Headline';
import { useHeldOrder } from './heldOrder';
import { useMore } from './NeedsYou';
import { STATUSES } from './status';
import { tasksHref, type PageFilters } from './url';
import type { SectionProps } from './useFlow';

const nobody = {
  open: 0,
  yours: 0,
  stuck: 0,
  onTrack: 0,
  unassessed: 0,
  waitingFor: 0,
  waitingSince: null,
};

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
  const picked = filters.developers.length === 1 ? filters.developers[0] : undefined;
  const chosen = (subject: string) => subject === picked;
  // The chosen person stays listed, so they can be chosen again to clear the filter.
  const listed =
    picked === undefined || page.people.some((p) => p.subject === picked)
      ? page.people
      : [...page.people, { ...nobody, subject: picked }];
  const held = useHeldOrder(listed, (p) => p.subject, epoch);
  const { rows, hidden, showAll, firstNew } = useMore(held, PEOPLE_SHOWN);
  const below = held.slice(rows.length).filter((p) => chosen(p.subject));
  const visible = [...rows, ...below];
  // The first row that "Show n more" reveals; a chosen one is already in view.
  const firstHidden = held.findIndex((p, i) => i >= PEOPLE_SHOWN && !chosen(p.subject));
  const choose = (subject: string) =>
    setFilters({ ...filters, developers: chosen(subject) ? [] : [subject] });
  if (!held.length) return null;
  return (
    <section>
      <h2>People</h2>
      <ul className="sf-list">
        {visible.map((person) => (
          <li key={person.subject}>
            {person.open > 0 || chosen(person.subject) ? (
              <button
                type="button"
                ref={
                  person === held[firstHidden] ? (el) => void (firstNew.current = el) : undefined
                }
                data-subject={person.subject}
                aria-pressed={chosen(person.subject)}
                onClick={() => choose(person.subject)}
              >
                <Avatar subject={person.subject} /> {person.subject}
              </button>
            ) : (
              <span>
                <Avatar subject={person.subject} /> {person.subject}
              </span>
            )}
            {person.open > 0 && (
              <>
                <span>{`${person.open} open`}</span>
                <SplitBar person={person} />
              </>
            )}
            {person.waitingFor > 0 && (
              <a href={tasksHref({ ...shown, waitingOn: [person.subject] })}>
                {`${tasks(person.waitingFor)} ${person.waitingFor === 1 ? 'waits' : 'wait'} for them`}
              </a>
            )}
          </li>
        ))}
      </ul>
      {hidden > below.length && (
        <button type="button" onClick={showAll}>
          {`Show ${hidden - below.length} more`}
        </button>
      )}
    </section>
  );
}
