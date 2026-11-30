import type { ComponentType } from 'react';
import { EventsPanel } from '../features/events';
import { ExplorerPanel } from '../features/explorer';
import { FlowPanel } from '../features/flow';
import { InspectorPanel } from '../features/inspector';
import { MetricsPanel } from '../features/metrics';
import { ReportsPanel, TasksPanel } from '../features/reports';
import { RunPanel } from '../features/run';

export type PanelId =
  'explorer' | 'flow' | 'metrics' | 'run' | 'tasks' | 'reports' | 'inspector' | 'events';

export type PanelGroup = 'left' | 'centre' | 'right' | 'bottom';

export interface PanelDef {
  id: PanelId;
  title: string;
  group: PanelGroup;
  component: ComponentType;
}

/** The panel registry. Later tasks fill the feature components, never this list. */
export const PANELS: readonly PanelDef[] = [
  { id: 'explorer', title: 'Explorer', group: 'left', component: ExplorerPanel },
  { id: 'flow', title: 'Flow', group: 'centre', component: FlowPanel },
  { id: 'metrics', title: 'Metrics', group: 'centre', component: MetricsPanel },
  { id: 'run', title: 'Run', group: 'centre', component: RunPanel },
  { id: 'tasks', title: 'Tasks', group: 'centre', component: TasksPanel },
  { id: 'reports', title: 'Reports', group: 'centre', component: ReportsPanel },
  { id: 'inspector', title: 'Inspector', group: 'right', component: InspectorPanel },
  { id: 'events', title: 'Events', group: 'bottom', component: EventsPanel },
];

export const PANEL_IDS: ReadonlySet<string> = new Set(PANELS.map((p) => p.id));
export const CENTRE_IDS: ReadonlySet<string> = new Set(
  PANELS.filter((p) => p.group === 'centre').map((p) => p.id),
);

export const panelDef = (id: string): PanelDef | undefined => PANELS.find((p) => p.id === id);

export const runTitle = (runTask: string | null): string => (runTask ? `Run · ${runTask}` : 'Run');
