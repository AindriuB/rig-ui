import { isQueueMode } from '../../state/store';
import type { QueueSettings } from '../queue/model';
import { useSyncExternalStore } from 'react';
import type { Filters, FlowMode, PortalTab } from '../../state';

export const VIEWS_KEY = 'rig-ui.views.v1';
export const MAX_NAME = 60;

export interface SavedView extends QueueSettings {
  id: string;
  name: string;
  filters: Pick<Filters, 'team' | 'repos' | 'developers' | 'states'>;
  flowMode: FlowMode;
  portalTab: PortalTab;
  createdAt: string;
}

const isStrings = (x: unknown): x is string[] =>
  Array.isArray(x) && x.every((i) => typeof i === 'string');

function isView(x: unknown): x is SavedView {
  if (typeof x !== 'object' || x === null) return false;
  const v = x as Record<string, unknown>;
  const f = v.filters as Record<string, unknown> | null | undefined;
  return (
    (v.queueMode === undefined || isQueueMode(v.queueMode)) &&
    (v.groupSteps === undefined || typeof v.groupSteps === 'boolean') &&
    (v.queueWorkflow === undefined || typeof v.queueWorkflow === 'string') &&
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.createdAt === 'string' &&
    (v.flowMode === 'combined' || v.flowMode === 'byDeveloper') &&
    typeof v.portalTab === 'string' &&
    typeof f === 'object' &&
    f !== null &&
    (f.team === undefined || typeof f.team === 'string') &&
    isStrings(f.repos) &&
    isStrings(f.developers) &&
    isStrings(f.states)
  );
}

function parse(raw: string | null): SavedView[] {
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; views?: unknown };
    if (parsed?.version === 1 && Array.isArray(parsed.views)) {
      const ok = parsed.views.filter(isView);
      if (ok.length !== parsed.views.length) {
        console.warn(
          `${VIEWS_KEY}: ignoring ${parsed.views.length - ok.length} malformed saved view(s)`,
        );
      }
      return ok;
    }
  } catch {
    // falls through to the warning below
  }
  console.warn(`${VIEWS_KEY}: unreadable or unsupported saved views, ignoring them`);
  return [];
}

let lastRaw: string | null = null;
let views: SavedView[] = [];
const listeners = new Set<() => void>();

/** Re-read storage; adopt it when it differs from what this tab last saw or wrote. */
function sync() {
  let raw: string | null;
  try {
    raw = localStorage.getItem(VIEWS_KEY);
  } catch {
    return;
  }
  if (raw === lastRaw) return;
  lastRaw = raw;
  views = parse(raw);
  for (const l of listeners) l();
}

sync();
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === VIEWS_KEY) sync();
  });
}

function commit(next: SavedView[]) {
  views = next;
  const raw = JSON.stringify({ version: 1, views });
  try {
    localStorage.setItem(VIEWS_KEY, raw);
    lastRaw = raw;
  } catch (e) {
    console.warn(`${VIEWS_KEY}: could not store saved views`, e);
  }
  for (const l of listeners) l();
}

export const getViews = (): SavedView[] => views;

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useViews(): SavedView[] {
  return useSyncExternalStore(subscribe, getViews, getViews);
}

/** An error message, or null when the name is acceptable. */
export function nameError(name: string, exceptId?: string): string | null {
  sync();
  const n = name.trim();
  if (!n) return 'Name is required.';
  if (n.length > MAX_NAME) return `Name must be at most ${MAX_NAME} characters.`;
  const lower = n.toLowerCase();
  if (views.some((v) => v.id !== exceptId && v.name.toLowerCase() === lower)) {
    return 'A view with that name already exists.';
  }
  return null;
}

let counter = 0;
const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `v-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Returns an error message, or null when the view was saved. */
export function saveView(
  name: string,
  capture: Pick<SavedView, 'filters' | 'flowMode' | 'portalTab'> & QueueSettings,
): string | null {
  const err = nameError(name);
  if (err) return err;
  const view: SavedView = {
    id: newId(),
    name: name.trim(),
    filters: {
      team: capture.filters.team,
      repos: [...capture.filters.repos],
      developers: [...capture.filters.developers],
      states: [...capture.filters.states],
    },
    queueMode: capture.queueMode,
    queueWorkflow: capture.queueWorkflow,
    groupSteps: capture.groupSteps,
    flowMode: capture.flowMode,
    portalTab: capture.portalTab,
    createdAt: new Date().toISOString(),
  };
  commit([...views, view]);
  return null;
}

export function renameView(id: string, name: string): string | null {
  const err = nameError(name, id);
  if (err) return err;
  commit(views.map((v) => (v.id === id ? { ...v, name: name.trim() } : v)));
  return null;
}

export function deleteView(id: string) {
  sync();
  commit(views.filter((v) => v.id !== id));
}
