import { render, screen } from '@testing-library/react';
import { flowFixture } from '../../api/fixtures/flow';
import type { FlowSnapshot } from '../../api/types';
import { Headline } from './Headline';
import { parseFilters } from './url';
import type { Flow } from './useFlow';

function show(totals: Partial<FlowSnapshot['totals']>, search = '', chosen = search) {
  const page = { ...flowFixture, totals: { ...flowFixture.totals, ...totals } };
  const flow = { page, shown: parseFilters(search), epoch: 0 } as Flow;
  return render(<Headline flow={flow} filters={parseFilters(chosen)} setFilters={() => {}} />);
}
const heading = () => screen.getByRole('heading', { level: 2 });
const said = (text: string) => screen.getByText(text);

it('states the counts from the totals in the plural, with unassessed apart', () => {
  show({ open: 20, yours: 2, needsSomeone: 3, stuck: 5, onTrack: 9, unassessed: 4 });
  expect(heading()).toHaveTextContent('2 tasks need you');
  said('3 tasks need someone but name nobody');
  said('5 tasks are stuck');
  said('9 tasks are on track');
  said('4 tasks are unassessed');
});

it('states the counts in the singular', () => {
  show({ open: 4, yours: 1, needsSomeone: 1, stuck: 1, onTrack: 1, unassessed: 1 });
  expect(heading()).toHaveTextContent('1 task needs you');
  said('1 task needs someone but names nobody');
  said('1 task is stuck');
  said('1 task is on track');
  said('1 task is unassessed');
});

it('says nothing waits on the reader, and leaves unassessed out at zero', () => {
  const view = show({ yours: 0, unassessed: 0 });
  expect(heading()).toHaveTextContent('Nothing is waiting on you by name');
  expect(view.container).not.toHaveTextContent('unassessed');
});

it('says what a filtered headline covers', () => {
  show({ yours: 1 }, '?dev=ann');
  expect(heading()).toHaveTextContent('ann: 1 task needs you');
});

it('takes the scope from the filters the numbers were read with', () => {
  show({ yours: 1 }, '?dev=ann', '?dev=bo');
  expect(heading()).toHaveTextContent('ann: 1 task needs you');
});

it('names every kind of filter in the scope', () => {
  show({ yours: 0 }, '?team=core&repo=rig&state=verified&workflow=kit');
  expect(heading()).toHaveTextContent(
    'rig, core, verified, kit: nothing is waiting on you by name',
  );
});

it('names the relay setting when more than half of the open tasks are unassessed', () => {
  const view = show({ open: 10, unassessed: 6 });
  expect(view.container).toHaveTextContent('--workflow-checks');
});

it('does not name the relay setting at exactly half', () => {
  const view = show({ open: 10, unassessed: 5 });
  expect(view.container).not.toHaveTextContent('--workflow-checks');
});

it('says when no open tasks are in the scope', () => {
  const view = show({ open: 0, yours: 0, stuck: 0, onTrack: 0, unassessed: 0, needsSomeone: 0 });
  said('No open tasks are in this scope.');
  expect(view.container).not.toHaveTextContent('--workflow-checks');
});
