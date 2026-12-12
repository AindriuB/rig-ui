// The pilot changes only a fresh visit. Existing scoped dashboard bookmarks
// must survive a reload even when the last filter is cleared.
export const dashboardPath = import.meta.env.VITE_OVERVIEW_HOME === '1' ? '/dashboard' : '/';

export function overviewEntry(url: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  return (
    url.pathname === '/overview' ||
    (dashboardPath === '/dashboard' && url.pathname === '/' && !url.search && !url.hash)
  );
}
