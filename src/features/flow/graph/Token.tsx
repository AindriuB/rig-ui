import { useEffect, useRef } from 'react';
import { DEVELOPER_INK, developerColour, initials, stateColour, type Theme } from '../../../theme';
import { TOKEN_MS } from './constants';
import type { Flight } from './model';

/**
 * begin="indefinite" + beginElement(): a bare animateMotion resolves begin=0 against the
 * persistent svg's timeline start, so tokens added later would skip their travel.
 */
function Motion({ path }: { path: string }) {
  const ref = useRef<SVGAnimateMotionElement>(null);
  useEffect(() => {
    const el = ref.current as (SVGAnimateMotionElement & { beginElement?: () => void }) | null;
    el?.beginElement?.();
  }, []);
  return (
    <animateMotion ref={ref} begin="indefinite" dur={`${TOKEN_MS}ms`} path={path} fill="freeze" />
  );
}

const startX = (path: string) => Number(/^M(-?[\d.]+)/.exec(path)?.[1] ?? 0);

export function Tokens({
  flights,
  theme,
  barR,
}: {
  flights: Flight[];
  theme: Theme;
  barR: number;
}) {
  return (
    <g className="flow-tokens" data-testid="flow-tokens">
      {flights.map((f) => {
        const caption = `${f.task} ${f.from} → ${f.to}`;
        const w = caption.length * 7 + 18;
        // Routes that start right of the bars (right-hand buses, stubs): caption goes left.
        const left = startX(f.route) >= barR;
        return (
          <g
            key={f.id}
            data-testid="flow-token"
            data-developer={f.developer}
            data-from={f.from}
            data-to={f.to}
          >
            <Motion path={f.route} />
            <circle
              r={11}
              fill={developerColour(f.developer)}
              stroke={stateColour(f.to, theme)}
              strokeWidth={2.5}
            />
            <text
              className="flow-token-initial"
              textAnchor="middle"
              dy="0.35em"
              fill={DEVELOPER_INK}
            >
              {initials(f.developer)}
            </text>
            <g className="flow-cap" data-testid="flow-token-caption">
              <rect x={left ? -18 - w : 18} y={-11} width={w} height={22} rx={11} />
              <text x={(left ? -18 - w : 18) + 9} y={4}>
                {caption}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
}
