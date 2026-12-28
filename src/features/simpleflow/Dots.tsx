import type { CSSProperties } from 'react';
import type { GroupedMove } from './changes';

/** One dot per ring pair and direction, running between the two ring centres. */
export function Dots({ moves, rings }: { moves: GroupedMove[]; rings: string[] }) {
  const centre = (index: number) => `${((index + 0.5) / rings.length) * 100}%`;
  return (
    <div className="rs-dots" aria-hidden="true">
      {moves.map((move) => {
        const a = rings.indexOf(move.from);
        const b = rings.indexOf(move.to);
        if (a < 0 || b < 0) return null;
        const way = move.forward ? 'forward' : 'return';
        const style = {
          '--rs-start': centre(Math.min(a, b)),
          '--rs-length': `${(Math.abs(b - a) / rings.length) * 100}%`,
        } as CSSProperties;
        return (
          <span key={`${move.from} ${move.to}`} className={`rs-run rs-${way}`} style={style}>
            <span className="rs-runner">
              <span
                className="rs-dot"
                data-mark="dot"
                data-from={move.from}
                data-to={move.to}
                data-way={way}
              >
                {move.count > 1 ? move.count : ''}
              </span>
            </span>
          </span>
        );
      })}
    </div>
  );
}
