import './ui.css';

const DOTS = [
  { name: 'red', colour: 'var(--sig-red)' },
  { name: 'amber', colour: 'var(--sig-amber)' },
  { name: 'green', colour: 'var(--sig-green)' },
] as const;

export type SignalColour = (typeof DOTS)[number]['name'];

export function SignalDots({ active }: { active?: SignalColour }) {
  return (
    <span className="ui-dots" role="img" aria-label={active ? `signal: ${active}` : 'signal'}>
      {DOTS.map((d) => (
        <i
          key={d.name}
          className="ui-dot"
          data-dot={d.name}
          data-active={active === d.name}
          style={{ background: d.colour }}
        />
      ))}
    </span>
  );
}
