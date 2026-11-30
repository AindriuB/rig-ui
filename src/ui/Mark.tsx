import './ui.css';

export function Mark() {
  return (
    <span className="ui-mark">
      <svg viewBox="0 0 48 16" width="30" height="10" aria-hidden="true" focusable="false">
        <line x1="6" y1="8" x2="42" y2="8" stroke="var(--border)" strokeWidth="2" />
        <circle cx="8" cy="8" r="4.5" fill="var(--sig-red)" />
        <circle cx="24" cy="8" r="4.5" fill="var(--sig-amber)" />
        <circle cx="40" cy="8" r="4.5" fill="var(--sig-green)" />
      </svg>
      <span>rig-ui</span>
    </span>
  );
}
