import { fireEvent, render, screen } from '@testing-library/react';
import { Avatar, Button, IconButton, Mark, SignalDots, StateChip } from '.';
import { act } from '@testing-library/react';
import { developerColour, initials, stateColour, useTheme } from '../theme';

function css(prop: 'background' | 'color', value: string): string {
  const el = document.createElement('span');
  el.style[prop] = value;
  return el.style[prop];
}

beforeEach(() => {
  localStorage.clear();
});

describe('ui primitives', () => {
  it('Avatar shows initials, subject title and developer colour', () => {
    render(<Avatar subject="ann.lee@example.com" />);
    const el = screen.getByTitle('ann.lee@example.com');
    expect(el).toHaveTextContent('AL');
    expect(el.style.background).toBe(css('background', developerColour('ann.lee@example.com')));
    expect(initials('ann.lee@example.com')).toBe('AL');
  });

  it('StateChip shows the state in its state colour', () => {
    render(<StateChip state="merged" />);
    const el = screen.getByText('merged');
    expect(el).toHaveAttribute('data-state', 'merged');
    expect(el.style.color).toBe(css('color', stateColour('merged', 'dark')));
  });

  it('StateChip follows a theme change', () => {
    function Probe() {
      const { setTheme } = useTheme();
      return <button onClick={() => setTheme('light')}>go light</button>;
    }
    render(
      <>
        <Probe />
        <StateChip state="planned" />
      </>,
    );
    const chip = screen.getByText('planned');
    expect(chip.style.color).toBe(css('color', stateColour('planned', 'dark')));
    act(() => screen.getByText('go light').click());
    expect(chip.style.color).toBe(css('color', stateColour('planned', 'light')));
    expect(stateColour('planned', 'light')).not.toBe(stateColour('planned', 'dark'));
  });

  it('SignalDots renders three dots and marks the active one', () => {
    const { container } = render(<SignalDots active="amber" />);
    expect(container.querySelectorAll('.ui-dot')).toHaveLength(3);
    expect(container.querySelector('[data-dot="amber"]')).toHaveAttribute('data-active', 'true');
    expect(container.querySelector('[data-dot="red"]')).toHaveAttribute('data-active', 'false');
  });

  it('SignalDots with no active dot marks none', () => {
    const { container } = render(<SignalDots />);
    expect(container.querySelector('[data-active="true"]')).toBeNull();
  });

  it('Button is a non-submitting button that fires onClick', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Go</Button>);
    const b = screen.getByRole('button', { name: 'Go' });
    expect(b).toHaveAttribute('type', 'button');
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('IconButton uses its label as the accessible name', () => {
    const onClick = vi.fn();
    render(
      <IconButton label="Toggle theme" onClick={onClick}>
        *
      </IconButton>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Toggle theme' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('Mark shows the wordmark and three dots', () => {
    const { container } = render(<Mark />);
    expect(screen.getByText('rig-ui')).toBeInTheDocument();
    expect(container.querySelectorAll('circle')).toHaveLength(3);
  });
});
