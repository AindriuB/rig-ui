import { fireEvent, render, screen } from '@testing-library/react';
import { Avatar, Button, IconButton, Mark, SignalDots, StateChip } from '.';
import { developerColour, initials } from '../theme';

beforeEach(() => {
  localStorage.clear();
});

describe('ui primitives', () => {
  it('Avatar shows initials, subject title and developer colour', () => {
    render(<Avatar subject="ann.lee@example.com" />);
    const el = screen.getByTitle('ann.lee@example.com');
    expect(el).toHaveTextContent('AL');
    expect(el.style.background).not.toBe('');
    expect(initials('ann.lee@example.com')).toBe('AL');
    expect(developerColour('ann.lee@example.com')).toBeTruthy();
  });

  it('StateChip shows the state in its state colour', () => {
    render(<StateChip state="merged" />);
    const el = screen.getByText('merged');
    expect(el).toHaveAttribute('data-state', 'merged');
    expect(el.style.color).not.toBe('');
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
