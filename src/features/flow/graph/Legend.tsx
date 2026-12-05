import type { Ref } from 'react';

export function Legend({ ref }: { ref?: Ref<HTMLDivElement> }) {
  return (
    <div className="flow-legend" data-testid="flow-legend" ref={ref}>
      <span>
        <svg width="14" height="30" aria-hidden="true">
          <line x1="7" y1="2" x2="7" y2="22" stroke="var(--muted)" strokeWidth="2.5" />
          <path d="M3 21 L7 28 L11 21 Z" fill="var(--muted)" />
        </svg>
        main path, with its count
      </span>
      <span>
        <svg width="40" height="24" aria-hidden="true">
          <path d="M2 4 H28 V19 H9" fill="none" stroke="var(--muted)" strokeWidth="2" />
          <circle cx="28" cy="4" r="3" fill="var(--muted)" />
          <path d="M10 15 L2 19 L10 23 Z" fill="var(--muted)" />
        </svg>
        joins a bus at the dot, leaves it at the arrow
      </span>
      <span>
        <svg width="34" height="14" aria-hidden="true">
          <line
            x1="2"
            y1="7"
            x2="32"
            y2="7"
            stroke="var(--bad)"
            strokeWidth="2"
            strokeDasharray="5 4"
          />
        </svg>
        sent back for fixes
      </span>
      <span>
        <svg width="34" height="20" aria-hidden="true">
          <line x1="17" y1="1" x2="17" y2="19" stroke="var(--muted)" strokeWidth="2" />
          <rect x="13" y="5" width="8" height="10" fill="var(--bg)" />
          <line x1="2" y1="10" x2="32" y2="10" stroke="var(--muted)" strokeWidth="2" />
        </svg>
        gap: passes under, doesn't join
      </span>
    </div>
  );
}
