import { useLayoutEffect, useRef } from 'react';
import type { FlowSnapshot } from '../../api/types';
import { STATUSES } from './status';
import { reasonLabel } from './TaskRow';
import type { TaskFilters } from './url';

interface Option {
  value: string;
  label: string;
}

function Group(props: {
  legend: string;
  options: Option[];
  selected: string[];
  label: (value: string) => string;
  onChange: (selected: string[]) => void;
}) {
  const { legend, options, selected, label, onChange } = props;
  // A value from the URL that HQ offers no choice for can still be removed.
  const extra = [...new Set(selected)]
    .filter((value) => !options.some((o) => o.value === value))
    .map((value) => ({ value, label: label(value) }));
  const all = [...options, ...extra];
  if (!all.length) return null;
  return (
    <fieldset>
      <legend>{legend}</legend>
      {all.map((o) => (
        <label key={o.value}>
          <input
            type="checkbox"
            checked={selected.includes(o.value)}
            onChange={(e) =>
              onChange(
                e.target.checked ? [...selected, o.value] : selected.filter((v) => v !== o.value),
              )
            }
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}

function chips(filters: TaskFilters) {
  const list: { text: string; without: TaskFilters }[] = [];
  const many = (name: string, field: 'repos' | 'developers' | 'states') =>
    filters[field].forEach((value, i) =>
      list.push({
        text: `${name} · ${value}`,
        without: { ...filters, [field]: filters[field].filter((_, j) => j !== i) },
      }),
    );
  if (filters.team)
    list.push({ text: `team · ${filters.team}`, without: { ...filters, team: undefined } });
  many('repo', 'repos');
  many('developer', 'developers');
  many('state', 'states');
  if (filters.workflow)
    list.push({
      text: `workflow · ${filters.workflow}`,
      without: { ...filters, workflow: undefined },
    });
  return list;
}

export function TaskFilterBar(props: {
  filters: TaskFilters;
  setFilters: (next: TaskFilters) => void;
  /** Where the reason and person choices come from; absent until read. */
  choices: FlowSnapshot | undefined;
}) {
  const { filters, setFilters, choices } = props;
  const bar = useRef<HTMLDivElement>(null);
  const removed = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (removed.current === null) return;
    const left = bar.current!.querySelectorAll<HTMLButtonElement>('.sf-chip');
    const next = left[Math.min(removed.current, left.length - 1)];
    (next ?? bar.current!.querySelector('input'))?.focus();
    removed.current = null;
  }, [filters]);

  return (
    <div ref={bar} className="sf-filters">
      {chips(filters).map((chip, i) => (
        <button
          key={`${i} ${chip.text}`}
          type="button"
          className="sf-chip"
          aria-label={`Remove filter ${chip.text}`}
          onClick={() => {
            removed.current = i;
            setFilters(chip.without);
          }}
        >
          {chip.text} ×
        </button>
      ))}
      <Group
        legend="Status"
        options={STATUSES.map((s) => ({ value: s.key, label: s.label }))}
        selected={filters.statuses}
        label={(value) => value}
        onChange={(statuses) => setFilters({ ...filters, statuses })}
      />
      <Group
        legend="Reason"
        options={(choices?.reasons ?? []).map((r) => ({
          value: r.key,
          label: reasonLabel(r.key, r.text),
        }))}
        selected={filters.reasons}
        label={(key) => reasonLabel(key)}
        onChange={(reasons) => setFilters({ ...filters, reasons })}
      />
      <Group
        legend="Waiting on"
        options={(choices?.people ?? [])
          .filter((p) => p.waitingFor > 0)
          .map((p) => ({ value: p.subject, label: p.subject }))}
        selected={filters.waitingOn}
        label={(value) => value}
        onChange={(waitingOn) => setFilters({ ...filters, waitingOn })}
      />
    </div>
  );
}
