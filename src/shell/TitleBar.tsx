import { useState } from 'react';
import { PaletteTrigger } from '../features/palette';
import { useStore } from '../state';
import { useTheme } from '../theme';
import { Avatar, Button, IconButton, Mark } from '../ui';

export function scopeLabel(filters: { team?: string; repos: string[] }): string {
  if (filters.team) return filters.team;
  if (filters.repos.length) return filters.repos.join(', ');
  return 'all repos';
}

export async function signOut(): Promise<void> {
  try {
    await fetch('/auth/logout', { method: 'POST', redirect: 'manual' });
  } catch {
    // Go to the login page regardless; the server drops the session on its own.
  }
  window.location.assign('/auth/login');
}

export function TitleBar({ onResetLayout }: { onResetLayout: () => void }) {
  const filters = useStore((s) => s.filters);
  const user = useStore((s) => s.user);
  const { theme, toggle } = useTheme();
  const [menu, setMenu] = useState(false);
  return (
    <header className="shell-title">
      <Mark />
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
              <button type="button" role="menuitem" onClick={() => void signOut()}>
                Sign out
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
