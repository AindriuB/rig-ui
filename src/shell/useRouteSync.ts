import { useEffect } from 'react';
import { useStore, workflowScope } from '../state';
import { formatRoute, parseRoute, routePath, type RouteState } from './routes';

const pick = (s: RouteState): RouteState => ({
  queueMode: s.queueMode,
  queueWorkflow: s.queueWorkflow,
  overviewQueue: s.overviewQueue,
  groupSteps: s.groupSteps,
  portalTab: s.portalTab,
  runTask: s.runTask,
  flowMode: s.flowMode,
  filters: s.filters,
});

function apply(url: string): void {
  const r = parseRoute(url);
  const st = useStore.getState();
  useStore.setState({
    queueMode: r.queueMode,
    ...workflowScope(st, r.queueWorkflow),
    overviewQueue: r.overviewQueue,
    groupSteps: r.groupSteps,
  });
  st.setFilters({
    team: r.filters.team,
    repos: r.filters.repos,
    developers: r.filters.developers,
    states: r.filters.states,
  });
  st.setFlowMode(r.flowMode);
  if (r.portalTab === 'run' && r.runTask) st.openRun(r.runTask);
  else st.setPortalTab(r.portalTab);
}

/**
 * Keep the URL and the store in step: load the route on mount, push a history
 * entry when the path changes, replace it when only the query changes, and
 * restore both on back and forward.
 */
export function useRouteSync(): void {
  useEffect(() => {
    let applying = true;
    apply(window.location.pathname + window.location.search);
    applying = false;

    const unsub = useStore.subscribe((s) => {
      if (applying) return;
      const next = formatRoute(pick(s));
      const cur = window.location.pathname + window.location.search;
      if (next === cur) return;
      const nextPath = routePath(s);
      if (nextPath !== window.location.pathname) window.history.pushState(null, '', next);
      else window.history.replaceState(null, '', next);
    });

    const onPop = () => {
      applying = true;
      try {
        apply(window.location.pathname + window.location.search);
      } finally {
        applying = false;
      }
    };
    window.addEventListener('popstate', onPop);
    return () => {
      unsub();
      window.removeEventListener('popstate', onPop);
    };
  }, []);
}
