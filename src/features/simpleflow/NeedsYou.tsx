import { useEffect, useRef, useState } from 'react';
import type { FlowSnapshot } from '../../api/types';
import { NEEDS_YOU_SHOWN } from './constants';
import { useHeldOrder } from './heldOrder';
import { reasonWords } from './Reasons';
import { taskHref, tasksHref, type PageFilters } from './url';
import { useSectionFocus } from './useSectionFocus';

/** The first `limit` rows until asked for more; then focus goes to the first new one. */
export function useMore<T>(items: T[], limit: number) {
  const [all, setAll] = useState(false);
  const firstNew = useRef<HTMLElement | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (all && asked.current) firstNew.current?.focus();
    asked.current = false;
  }, [all]);
  const hidden = all ? 0 : Math.max(0, items.length - limit);
  const showAll = () => {
    asked.current = true;
    setAll(true);
  };
  return { rows: all ? items : items.slice(0, limit), hidden, showAll, firstNew };
}

export function NeedsYou({
  page,
  shown,
  epoch,
}: {
  page: FlowSnapshot;
  shown: PageFilters;
  epoch: number;
}) {
  const held = useHeldOrder(page.yours, (t) => `${t.repo}/${t.id}`, epoch);
  const { rows, hidden, showAll, firstNew } = useMore(held, NEEDS_YOU_SHOWN);
  // HQ sends at most 200 rows.
  const beyond = page.totals.yours - page.yours.length;
  // After useMore's effect, so "Show n more" has already moved focus to its row.
  const { target, box } = useSectionFocus<HTMLHeadingElement>();
  if (!held.length) return null;
  return (
    <section className="sf-section" {...box}>
      <h2 ref={target} tabIndex={-1}>
        Needs you
      </h2>
      <ul className="sf-list">
        {rows.map((task, i) => (
          <li key={`${task.repo}/${task.id}`}>
            <a
              ref={i === NEEDS_YOU_SHOWN ? (el) => void (firstNew.current = el) : undefined}
              href={taskHref(task.repo, task.id)}
            >
              {task.title}
            </a>
            {task.reasons?.[0] && <span>{reasonWords(task.reasons[0])}</span>}
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" onClick={showAll}>
          {`Show ${hidden} more`}
        </button>
      )}
      {hidden === 0 && beyond > 0 && (
        <a
          href={tasksHref({ ...shown, statuses: ['yours'] })}
        >{`${beyond} more ${beyond === 1 ? 'is' : 'are'} in Tasks`}</a>
      )}
    </section>
  );
}
