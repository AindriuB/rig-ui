import { overviewHref } from '../features/queue/overviewRoute';
import { useState } from 'react';
import { PaletteTrigger } from '../features/palette';
import { flowHref } from '../features/simpleflow/url';
import { useStore } from '../state';
import { useTheme } from '../theme';
import { Avatar, Button, IconButton, Mark } from '../ui';

export function scopeLabel(filters: { team?: string; repos: string[] }): string {
  if (filters.team) return filters.team;
  if (filters.repos.length) return filters.repos.join(', ');
  return 'all repos';
}

export function TitleBar({ onResetLayout }: { onResetLayout: () => void }) {
  const filters = useStore((s) => s.filters);
  const workflow = useStore((s) => s.queueWorkflow);
  const overviewQueue = useStore((s) => s.overviewQueue);
  const user = useStore((s) => s.user);
  const { theme, toggle } = useTheme();
  const [menu, setMenu] = useState(false);
  return (
    <header className="shell-title">
      <Mark />
      <a className="shell-queue" href={overviewHref(filters, workflow, overviewQueue)}>
        Overview
      </a>
      <a className="shell-queue" href={flowHref({ ...filters, workflow })}>
        New Flow
      </a>
      <button
        className="shell-queue"
        onClick={() => useStore.setState({ queueMode: 'blocking', portalTab: 'flow' })}
      >
        Queue
      </button>
      <div className="shell-crumb">
        realm <b>homelab</b> / <b>{scopeLabel(filters)}</b>
      </div>
      <div className="shell-slot">
        <PaletteTrigger />
      </div>
      <Button onClick={onResetLayout}>Reset layout</Button>
      <IconButton
        label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        onClick={toggle}
      >
        {theme === 'dark' ? '☾' : '☀'}
      </IconButton>
      {user && (
        <div className="shell-user">
          <button
            type="button"
            className="shell-avatar-btn"
            aria-label={`Account: ${user.name}`}
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu((v) => !v)}
          >
            <Avatar subject={user.subject} />
          </button>
          {menu && (
            <div role="menu" className="shell-menu">
              <form method="post" action="/auth/logout">
                <button type="submit" role="menuitem">
                  Sign out
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
