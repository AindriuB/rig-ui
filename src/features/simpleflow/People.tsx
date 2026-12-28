import { useEffect, useRef } from 'react';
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
  const heading = useRef<HTMLHeadingElement>(null);
  // What has focus inside the section; a blur means the reader moved, removal sends none.
  const focused = useRef<Element | null>(null);
  // After useMore's effect, so "Show n more" has already moved focus to its row.
  useEffect(() => {
    if (focused.current?.isConnected !== false) return;
    focused.current = null;
    heading.current?.focus({ preventScroll: true });
  });
  const choose = (subject: string) =>
    setFilters({ ...filters, developers: chosen(subject) ? [] : [subject] });
  if (!held.length) return null;
  return (
    <section onFocus={(e) => (focused.current = e.target)} onBlur={() => (focused.current = null)}>
      <h2 ref={heading} tabIndex={-1}>
        People
      </h2>
      <ul className="sf-list">
        {visible.map((person) => {
          const button = person.open > 0 || chosen(person.subject);
          // "Show n more" focuses the first new row's button, else its link, else the row.
          const mark =
            person === held[firstHidden]
              ? (el: HTMLElement | null) => void (firstNew.current = el)
              : undefined;
          const bare = !button && !person.waitingFor;
          return (
            <li
              key={person.subject}
              ref={bare ? mark : undefined}
              tabIndex={bare && mark ? -1 : undefined}
            >
              {button ? (
                <button
                  type="button"
                  ref={mark}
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
                <a
                  ref={button ? undefined : mark}
                  href={tasksHref({ ...shown, waitingOn: [person.subject] })}
                >
                  {`${tasks(person.waitingFor)} ${person.waitingFor === 1 ? 'waits' : 'wait'} for them`}
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {hidden > below.length && (
        <button type="button" onClick={showAll}>
          {`Show ${hidden - below.length} more`}
        </button>
      )}
    </section>
  );
}
