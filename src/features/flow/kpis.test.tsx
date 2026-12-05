import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tasksFixture, workflowsFixture } from '../../api/fixtures';
import { taskKey } from '../../api/types';
import { resetStore, useStore } from '../../state';
import { FlowPanel } from './index';

vi.mock('../lanes', () => ({ Lanes: () => <div data-testid="lanes-stub" /> }));
vi.mock('./FlowGraph', () => ({ FlowGraph: () => <div data-testid="graph-stub" /> }));

beforeEach(() => {
  resetStore();
  useStore.setState({
    tasks: new Map(tasksFixture.map((t) => [taskKey(t.repo, t.id), t])),
    workflows: workflowsFixture,
  });
});

describe('flow KPIs', () => {
  it('read In progress · N tasks', () => {
    render(<FlowPanel />);
    const open = tasksFixture.filter((t) => t.state !== 'merged').length;
    const kpi = screen.getByTestId('flow-kpi-in-progress').closest('.flow-kpi')!;
    expect(kpi).toHaveTextContent(`In progress · ${open} tasks`);
  });

  it('read In a fix loop · X% (n of N tasks)', () => {
    render(<FlowPanel />);
    const fix = tasksFixture.filter((t) => t.rounds > 1).length;
    const n = tasksFixture.length;
    const x = Math.round((fix / n) * 100);
    const kpi = screen.getByTestId('flow-kpi-fix-loop').closest('.flow-kpi')!;
    expect(kpi).toHaveTextContent(`In a fix loop · ${x}% (${fix} of ${n} tasks)`);
  });

  it('hover sets the matching kpi focus and leave clears it', () => {
    render(<FlowPanel />);
    const a = screen.getByTestId('flow-kpi-in-progress').closest('.flow-kpi')!;
    const b = screen.getByTestId('flow-kpi-fix-loop').closest('.flow-kpi')!;
    fireEvent.mouseEnter(a);
    expect(useStore.getState().focus).toEqual({ kind: 'kpi', kpi: 'in-progress' });
    fireEvent.mouseLeave(a);
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
    fireEvent.mouseEnter(b);
    expect(useStore.getState().focus).toEqual({ kind: 'kpi', kpi: 'fix-loop' });
    fireEvent.mouseLeave(b);
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
  });

  it('AC10 read the same with extra zero-count edges and states', () => {
    const base = workflowsFixture[0]!;
    useStore.setState({
      workflows: [
        {
          ...base,
          initial: 'planned',
          states: [...base.states, { name: 'parked', final: false, count: 0 }],
          edges: [
            { from: '*', to: 'parked', count: 0 },
            { from: 'planned', to: 'parked', count: 0 },
            ...base.edges,
          ],
        },
      ],
    });
    render(<FlowPanel />);
    const open = tasksFixture.filter((t) => t.state !== 'merged').length;
    const fix = tasksFixture.filter((t) => t.rounds > 1).length;
    const n = tasksFixture.length;
    expect(screen.getByTestId('flow-kpi-in-progress').closest('.flow-kpi')).toHaveTextContent(
      `In progress · ${open} tasks`,
    );
    expect(screen.getByTestId('flow-kpi-fix-loop').closest('.flow-kpi')).toHaveTextContent(
      `In a fix loop · ${Math.round((fix / n) * 100)}% (${fix} of ${n} tasks)`,
    );
  });
});
