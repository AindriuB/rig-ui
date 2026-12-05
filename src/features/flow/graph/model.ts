import type { Focus } from '../../../state';

/** One state row as the graph draws it: filtered counts and who holds the tasks. */
export interface RowModel {
  name: string;
  final: boolean;
  start: boolean;
  action?: string;
  human?: boolean;
  /** Visible tasks here (filters applied). */
  count: number;
  /** All tasks of the workflow here (filters ignored); the M of "N of M". */
  all: number;
  waitSeconds: number | null;
  oldestId: string | null;
  owners: string[];
  longest: boolean;
}

export interface Flight {
  id: number;
  from: string;
  to: string;
  developer: string;
  task: string;
  route: string;
  edge: string;
}

/** Which parts are lit. `active` false means no focus and no flight: nothing dims. */
export interface View {
  active: boolean;
  row: (state: string) => boolean;
  edge: (id: string) => boolean;
  stub: (to: string) => boolean;
  /** Counts for "N of M", when a developer, repo or team has focus. */
  counts: Map<string, number> | null;
  avatars: boolean;
  developers: Set<string>;
  primary: string | null;
  flying: boolean;
}

export const focusAttr = (view: View, lit: boolean): 'lit' | 'dim' | undefined =>
  view.active ? (lit ? 'lit' : 'dim') : undefined;

export type TipTarget =
  | { kind: 'state'; state: string }
  | { kind: 'edge'; from: string; to: string }
  | { kind: 'bus'; to: string }
  | { kind: 'stub'; to: string };

export interface Hover {
  focus: Focus;
  tip: TipTarget;
}
