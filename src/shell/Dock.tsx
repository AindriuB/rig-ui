import { createDockview, themeDark, themeLight, type DockviewApi } from 'dockview';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../state';
import { useTheme, type Theme } from '../theme';
import { activatePanel, buildDefaultLayout, restoreLayout, saveLayout } from './layout';
import { CENTRE_IDS, PANEL_IDS, panelDef, runTitle, type PanelId } from './panels';

interface Mounted {
  element: HTMLElement;
  id: PanelId;
}

/** Fill the dock with the stored layout, or the default when there is none or it is bad. */
function populate(api: DockviewApi): void {
  if (!restoreLayout(api)) {
    api.clear();
    buildDefaultLayout(api);
  }
  api.getPanel('run')?.api.setTitle(runTitle(useStore.getState().runTask));
  const tab = useStore.getState().portalTab;
  if (PANEL_IDS.has(tab)) activatePanel(api, tab);
  saveLayout(api);
}

const dockTheme = (t: Theme) => (t === 'light' ? themeLight : themeDark);

export interface DockHandle {
  api: DockviewApi;
  /** Restore the default layout and overwrite the stored one. */
  reset: () => void;
}

export function Dock({ onApi }: { onApi: (handle: DockHandle | null) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState<Mounted[]>([]);
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  const apiRef = useRef<DockviewApi | null>(null);
  const onApiRef = useRef(onApi);
  useEffect(() => {
    onApiRef.current = onApi;
  });

  useEffect(() => {
    const el = host.current!;
    let ready = false; // no saving while the layout is being built
    let quiet = true; // no store writes from dock events while the dock follows the store
    const api = createDockview(el, {
      theme: dockTheme(themeRef.current),
      disableAutoResizing: false,
      createComponent: ({ id, name }) => {
        const element = document.createElement('div');
        element.className = 'dock-panel';
        const known = PANEL_IDS.has(name);
        let hiddenSub: { dispose(): void } | undefined;
        return {
          element,
          init: (params) => {
            const mark = (visible: boolean) =>
              element.classList.toggle('dock-panel-hidden', !visible);
            mark(params.api.isVisible);
            hiddenSub = params.api.onDidVisibilityChange((e) => mark(e.isVisible));
            if (known)
              setMounted((m) => [
                ...m.filter((x) => x.id !== id),
                { element, id: name as PanelId },
              ]);
          },
          dispose: () => {
            hiddenSub?.dispose();
            setMounted((m) => m.filter((x) => x.element !== element));
          },
        };
      },
    });

    const subs = [
      api.onDidLayoutChange(() => {
        if (ready) saveLayout(api);
      }),
      api.onDidActivePanelChange((e) => {
        if (quiet || !e.panel) return;
        const id = e.panel.id;
        if (CENTRE_IDS.has(id) && useStore.getState().portalTab !== id) {
          useStore.getState().setPortalTab(id as 'flow');
        }
      }),
    ];

    apiRef.current = api;
    populate(api);
    ready = true;
    quiet = false;
    onApiRef.current({
      api,
      reset: () => {
        quiet = true;
        try {
          api.clear();
          buildDefaultLayout(api);
          api.getPanel('run')?.api.setTitle(runTitle(useStore.getState().runTask));
          const tab = useStore.getState().portalTab;
          if (PANEL_IDS.has(tab)) activatePanel(api, tab);
          saveLayout(api);
        } finally {
          quiet = false;
        }
      },
    });

    const unsub = useStore.subscribe((s, prev) => {
      if (s.runTask !== prev.runTask) api.getPanel('run')?.api.setTitle(runTitle(s.runTask));
      if (s.portalTab !== prev.portalTab || (s.portalTab === 'run' && s.runTask !== prev.runTask)) {
        quiet = true;
        try {
          activatePanel(api, s.portalTab);
        } finally {
          quiet = false;
        }
      }
    });

    return () => {
      unsub();
      apiRef.current = null;
      subs.forEach((d) => d.dispose());
      onApiRef.current(null);
      api.dispose();
      setMounted([]);
    };
  }, []);

  useEffect(() => {
    themeRef.current = theme;
    apiRef.current?.updateOptions({ theme: dockTheme(theme) });
  }, [theme]);

  return (
    <>
      <div ref={host} className="rig-dock" data-testid="dock" />
      {mounted.map(({ element, id }) => {
        const Comp = panelDef(id)!.component;
        return createPortal(<Comp />, element, id);
      })}
    </>
  );
}
