import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore, useStore } from './store';

beforeEach(resetStore);

describe('view actions', () => {
  it('toggles repos and developers and clears', () => {
    const s = () => useStore.getState();
    s().toggleRepo('a');
    s().toggleRepo('b');
    s().toggleRepo('a');
    s().toggleDeveloper('x');
    expect(s().filters.repos).toEqual(['b']);
    expect(s().filters.developers).toEqual(['x']);
    s().setFilters({ team: 't' });
    expect(s().filters.team).toBe('t');
    s().clearFilters();
    expect(s().filters).toEqual({ repos: [], developers: [], states: [] });
  });
  it('openRun sets runTask, selection and tab', () => {
    useStore.getState().openRun('r/t-1');
    const s = useStore.getState();
    expect(s.runTask).toBe('r/t-1');
    expect(s.selection).toEqual({ kind: 'task', key: 'r/t-1' });
    expect(s.portalTab).toBe('run');
  });
});
