import type { DockviewApi } from 'dockview';
import { useStore } from '../state';
import { CENTRE_IDS, PANELS, PANEL_IDS, panelDef, runTitle, type PanelId } from './panels';

export const LAYOUT_KEY = 'rig-ui.layout.v1';

const EXPLORER_WIDTH = 240;
const INSPECTOR_WIDTH = 300;
const EVENTS_HEIGHT = 220;

/** Add every panel in the registry's default arrangement. Call on an empty dock. */
export function buildDefaultLayout(api: DockviewApi): void {
  const runTask = useStore.getState().runTask;
  const base = { renderer: 'always' } as const;
  const title = (id: PanelId) => (id === 'run' ? runTitle(runTask) : panelDef(id)!.title);
  for (const p of PANELS) {
    if (p.id === 'flow') {
      api.addPanel({ ...base, id: 'flow', component: 'flow', title: title('flow') });
    }
  }
  for (const p of PANELS) {
    if (p.group === 'centre' && p.id !== 'flow') {
      api.addPanel({
        ...base,
        id: p.id,
        component: p.id,
        title: title(p.id),
        inactive: true,
        position: { referencePanel: 'flow' },
      });
    }
  }
  api.addPanel({
    ...base,
    id: 'explorer',
    component: 'explorer',
    title: title('explorer'),
    initialWidth: EXPLORER_WIDTH,
    position: { referencePanel: 'flow', direction: 'left' },
  });
  api.addPanel({
    ...base,
    id: 'inspector',
    component: 'inspector',
    title: title('inspector'),
    initialWidth: INSPECTOR_WIDTH,
    position: { referencePanel: 'flow', direction: 'right' },
  });
  api.addPanel({
    ...base,
    id: 'events',
    component: 'events',
    title: title('events'),
    initialHeight: EVENTS_HEIGHT,
    position: { referencePanel: 'flow', direction: 'below' },
  });
}

/** True when `data` looks like a layout that only names known panels. */
export function isValidLayout(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const d = data as { grid?: unknown; panels?: unknown };
  if (!d.grid || typeof d.grid !== 'object') return false;
  if (!d.panels || typeof d.panels !== 'object') return false;
  const entries = Object.entries(d.panels as Record<string, unknown>);
  if (entries.length === 0) return false;
  return entries.every(([key, v]) => {
    if (!PANEL_IDS.has(key) || !v || typeof v !== 'object') return false;
    const p = v as { id?: unknown; contentComponent?: unknown };
    return (
      p.id === key && typeof p.contentComponent === 'string' && PANEL_IDS.has(p.contentComponent)
    );
  });
}

/** Load the stored layout; false (with the dock left empty) when there is none or it is bad. */
export function restoreLayout(api: DockviewApi): boolean {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LAYOUT_KEY);
  } catch {
    return false;
  }
  if (!raw) return false;
  try {
    const data: unknown = JSON.parse(raw);
    if (!isValidLayout(data)) return false;
    api.fromJSON(data as ReturnType<DockviewApi['toJSON']>);
    return true;
  } catch {
    api.clear();
    return false;
  }
}

export function saveLayout(api: DockviewApi): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(api.toJSON()));
  } catch {
    // Storage unavailable: the layout lasts for this page only.
  }
}

/** Activate a panel, re-adding a closed centre panel next to its siblings. */
export function activatePanel(api: DockviewApi, id: PanelId): void {
  let panel = api.getPanel(id);
  if (!panel) {
    const def = panelDef(id);
    if (!def) return;
    const sibling = api.panels.find((p) => p.id !== id && CENTRE_IDS.has(p.id));
    const fallback = api.panels.find((p) => p.id !== id);
    panel = api.addPanel({
      id,
      component: id,
      renderer: 'always',
      title: id === 'run' ? runTitle(useStore.getState().runTask) : def.title,
      position: sibling
        ? { referencePanel: sibling.id }
        : fallback
          ? { referencePanel: fallback.id, direction: 'right' }
          : undefined,
    });
  }
  panel.api.setActive();
}
