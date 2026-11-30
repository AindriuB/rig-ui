import type { DockviewApi } from 'dockview';
import { useState, type ReactNode } from 'react';
import { useStore, type PortalTab } from '../state';
import { IconButton } from '../ui';
import { activatePanel } from './layout';

type View = 'flow' | 'metrics' | 'tasks' | 'audit' | 'reports';

const ICONS: Record<View, ReactNode> = {
  flow: (
    <path d="M7.5 12h4l5-5M11.5 12l5 5M5 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM19 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM19 15.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z" />
  ),
  metrics: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  tasks: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
  audit: <path d="M5 11a6 6 0 1 0 12 0 6 6 0 0 0-12 0zM20 20l-4.3-4.3" />,
  reports: <path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5" />,
};

const VIEWS: { view: View; label: string }[] = [
  { view: 'flow', label: 'Flow' },
  { view: 'metrics', label: 'Metrics' },
  { view: 'tasks', label: 'Tasks' },
  { view: 'audit', label: 'Audit' },
  { view: 'reports', label: 'Reports' },
];

export function ActivityBar({ api }: { api: DockviewApi | null }) {
  const portalTab = useStore((s) => s.portalTab);
  const eventsTab = useStore((s) => s.eventsTab);
  // The portal tab that was showing when Audit was chosen; Audit is the active
  // view until the portal tab changes again.
  const [auditAt, setAuditAt] = useState<PortalTab | null>(null);
  const auditActive = auditAt === portalTab && eventsTab === 'audit';

  const choose = (view: View) => {
    if (view === 'audit') {
      useStore.getState().setEventsTab('audit');
      setAuditAt(useStore.getState().portalTab);
      if (api) activatePanel(api, 'events');
      return;
    }
    setAuditAt(null);
    useStore.getState().setPortalTab(view);
    // Same tab chosen again: the store did not change, so bring the panel forward here.
    if (api) activatePanel(api, view);
  };

  const pressed = (view: View) =>
    view === 'audit' ? auditActive : !auditActive && portalTab === view;

  return (
    <nav className="shell-activity" aria-label="Views">
      {VIEWS.map(({ view, label }) => (
        <IconButton
          key={view}
          label={label}
          aria-pressed={pressed(view)}
          onClick={() => choose(view)}
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            {ICONS[view]}
          </svg>
        </IconButton>
      ))}
    </nav>
  );
}
