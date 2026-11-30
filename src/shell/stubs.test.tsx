import { render, screen } from '@testing-library/react';
import { PANELS } from './panels';
import { CommandPalette, PaletteTrigger } from '../features/palette';
import { Lanes } from '../features/lanes';
import { SavedViewsSection } from '../features/reports';

describe('stubs', () => {
  it.each(PANELS.map((p) => [p.id, p.component] as const))('%s renders its test id', (id, C) => {
    render(<C />);
    expect(screen.getByTestId(`panel-${id}`)).toBeInTheDocument();
  });

  it('non-panel stubs render nothing', () => {
    const { container } = render(
      <>
        <Lanes />
        <CommandPalette />
        <PaletteTrigger />
        <SavedViewsSection />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
