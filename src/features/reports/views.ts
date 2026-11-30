import { useSyncExternalStore } from 'react';
import type { Filters, FlowMode, PortalTab } from '../../state';

export const VIEWS_KEY = 'rig-ui.views.v1';
export const MAX_NAME = 60;

export interface SavedView {
  id: string;
  name: string;
  filters: Pick<Filters, 'team' | 'repos' | 'developers' | 'states'>;
  flowMode: FlowMode;
  portalTab: PortalTab;
  createdAt: string;
}

function load(): SavedView[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(VIEWS_KEY);
  } catch {
    return [];
  }
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; views?: unknown };
    if (parsed?.version === 1 && Array.isArray(parsed.views)) return parsed.views as SavedView[];
  } catch {
    // falls through to the warning below
  }
  console.warn(`${VIEWS_KEY}: unreadable or unsupported saved views, ignoring them`);
  return [];
}

let views: SavedView[] = load();
const listeners = new Set<() => void>();

function commit(next: SavedView[]) {
  views = next;
  try {
    localStorage.setItem(VIEWS_KEY, JSON.stringify({ version: 1, views }));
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
  capture: Pick<SavedView, 'filters' | 'flowMode' | 'portalTab'>,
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
  commit(views.filter((v) => v.id !== id));
}
