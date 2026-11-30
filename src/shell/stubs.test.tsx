import { render, screen } from '@testing-library/react';
import { PANELS } from './panels';

describe('stubs', () => {
  it.each(PANELS.map((p) => [p.id, p.component] as const))('%s renders its test id', (id, C) => {
    render(<C />);
    expect(screen.getByTestId(`panel-${id}`)).toBeInTheDocument();
  });
});
