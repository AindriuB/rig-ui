import { useCallback, useState } from 'react';
import { CommandPalette } from '../features/palette';
import { ActivityBar } from './ActivityBar';
import { Dock, type DockHandle } from './Dock';
import { StatusBar } from './StatusBar';
import { TitleBar } from './TitleBar';
import './shell.css';

export function Shell() {
  const [handle, setHandle] = useState<DockHandle | null>(null);
  const reset = useCallback(() => handle?.reset(), [handle]);
  return (
    <div className="shell">
      <TitleBar onResetLayout={reset} />
      <ActivityBar api={handle?.api ?? null} />
      <main className="shell-main">
        <Dock onApi={setHandle} />
      </main>
      <StatusBar />
      <CommandPalette />
    </div>
  );
}
