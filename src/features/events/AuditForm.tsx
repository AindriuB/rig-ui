import { useState, type FormEvent } from 'react';
import type { AuditQuery } from './model';

export function AuditForm({
  initial,
  busy,
  onSearch,
}: {
  initial: AuditQuery;
  busy: boolean;
  onSearch: (q: AuditQuery) => void;
}) {
  const [q, setQ] = useState(initial);
  const set = (k: keyof AuditQuery) => (e: { target: { value: string } }) =>
    setQ((p) => ({ ...p, [k]: e.target.value }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSearch(q);
  };
  return (
    <form className="ev-audit" onSubmit={submit}>
      <label>
        Developer
        <input value={q.developer} onChange={set('developer')} />
      </label>
      <label>
        Repo
        <input value={q.repo} onChange={set('repo')} />
      </label>
      <label>
        From
        <input type="datetime-local" value={q.from} onChange={set('from')} />
      </label>
      <label>
        To
        <input type="datetime-local" value={q.to} onChange={set('to')} />
      </label>
      <button type="submit" disabled={busy}>
        Search
      </button>
    </form>
  );
}
