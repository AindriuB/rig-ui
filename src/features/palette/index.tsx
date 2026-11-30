import { Command } from 'cmdk';
import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { useStore } from '../../state';
import { Avatar, StateChip } from '../../ui';
import { GROUP_ORDER, searchItems, type PaletteItem } from './search';
import './palette.css';

export { searchItems } from './search';
export type { PaletteItem } from './search';

const usePalette = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

/** Test helper: close the dialog. */
export const resetPalette = (): void => usePalette.setState({ open: false });

export const isMac = (): boolean =>
  typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

export function PaletteTrigger() {
  const setOpen = usePalette((s) => s.setOpen);
  return (
    <button type="button" className="palette-trigger" onClick={() => setOpen(true)}>
      <span>Go to task, repo, developer or ticket</span>
      <kbd>{isMac() ? '⌘K' : 'Ctrl K'}</kbd>
    </button>
  );
}

function select(item: PaletteItem) {
  const s = useStore.getState();
  switch (item.kind) {
    case 'best':
    case 'task':
    case 'ticket':
      s.openRun(item.key);
      break;
    case 'repo':
      if (!s.filters.repos.includes(item.repo)) s.toggleRepo(item.repo);
      break;
    case 'developer':
      if (!s.filters.developers.includes(item.developer)) s.toggleDeveloper(item.developer);
      break;
    case 'team':
      s.setFilters({ team: item.team });
      break;
  }
}

function Label({ item }: { item: PaletteItem }) {
  switch (item.kind) {
    case 'best':
      return (
        <>
          <b>{item.task.short}</b> <span>{item.task.title}</span> <code>{item.matched}</code>{' '}
          <StateChip state={item.task.state} />
          <small>{item.task.repo}</small>
        </>
      );
    case 'task':
      return (
        <>
          <b>{item.task.short}</b> <span>{item.task.title}</span>{' '}
          <StateChip state={item.task.state} />
          <small>{item.task.repo}</small>
        </>
      );
    case 'ticket':
      return (
        <>
          <b>{item.ticket}</b> <span>{item.task.title}</span> <small>{item.key}</small>
        </>
      );
    case 'repo':
      return <b>{item.repo}</b>;
    case 'developer':
      return (
        <>
          <Avatar subject={item.developer} /> <b>{item.developer}</b>
        </>
      );
    case 'team':
      return <b>{item.team}</b>;
  }
}

export function CommandPalette() {
  const open = usePalette((s) => s.open);
  const setOpen = usePalette((s) => s.setOpen);
  const [query, setQuery] = useState('');
  const tasks = useStore((s) => s.tasks);
  const repos = useStore((s) => s.repos);
  const developers = useStore((s) => s.developers);
  const teams = useStore((s) => s.teams);
  const previous = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k') return;
      const wanted = isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!wanted) return;
      e.preventDefault();
      if (!usePalette.getState().open) {
        previous.current = document.activeElement as HTMLElement | null;
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [setOpen]);

  // Remember what had focus when opened from the trigger, too.
  useEffect(() => {
    if (open && !previous.current) previous.current = document.activeElement as HTMLElement | null;
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery('');
    const el = previous.current;
    previous.current = null;
    if (el && el.isConnected) setTimeout(() => el.focus(), 0);
  };

  const items = useMemo(
    () => searchItems(query, { tasks, repos, developers, teams }),
    [query, tasks, repos, developers, teams],
  );

  return (
    <Command.Dialog
      open={open}
      onOpenChange={(o) => (o ? setOpen(true) : close())}
      label="Go to"
      shouldFilter={false}
      className="palette-dialog"
      overlayClassName="palette-overlay"
      contentClassName="palette-content"
    >
      <Command.Input
        value={query}
        onValueChange={setQuery}
        placeholder="Go to task, repo, developer or ticket"
      />
      <Command.List>
        <Command.Empty>{query.trim() ? 'No matches' : 'Type to search'}</Command.Empty>
        {items[0]?.kind === 'best' && (
          <Command.Group heading="Best match">
            <Command.Item
              key={items[0].value}
              value={items[0].value}
              onSelect={() => {
                select(items[0]!);
                close();
              }}
            >
              <Label item={items[0]} />
            </Command.Item>
          </Command.Group>
        )}
        {GROUP_ORDER.map((group) => {
          const inGroup = items.filter((i) => i.group === group);
          if (!inGroup.length) return null;
          return (
            <Command.Group key={group} heading={group}>
              {inGroup.map((item) => (
                <Command.Item
                  key={item.value}
                  value={item.value}
                  onSelect={() => {
                    select(item);
                    close();
                  }}
                >
                  <Label item={item} />
                </Command.Item>
              ))}
            </Command.Group>
          );
        })}
      </Command.List>
    </Command.Dialog>
  );
}
