import type { FlowCounts, TaskStatus } from '../../api/types';

/** In the order HQ assigns them. `count` is the member of the flow totals. */
export const STATUSES: readonly {
  key: TaskStatus;
  count: keyof Pick<FlowCounts, 'yours' | 'stuck' | 'onTrack' | 'unassessed'>;
  label: string;
  className: string;
}[] = [
  { key: 'yours', count: 'yours', label: 'Yours', className: 'sf-yours' },
  { key: 'stuck', count: 'stuck', label: 'Stuck', className: 'sf-stuck' },
  { key: 'on_track', count: 'onTrack', label: 'On track', className: 'sf-on-track' },
  { key: 'unassessed', count: 'unassessed', label: 'Unassessed', className: 'sf-unassessed' },
];
