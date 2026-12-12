import type { AppState } from '../../state';

export function overviewHref(filters: AppState['filters'], workflow?: string) {
  const params = new URLSearchParams();
  if (filters.team) params.set('team', filters.team);
  for (const repo of filters.repos) params.append('repo', repo);
  for (const dev of filters.developers) params.append('dev', dev);
  for (const state of filters.states) params.append('state', state);
  if (workflow) params.set('workflow', workflow);
  return '/overview' + (params.size ? '?' + params : '');
}
