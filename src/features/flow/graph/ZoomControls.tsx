import { canZoomIn, canZoomOut } from './zoom';

export interface ZoomControlsProps {
  scale: number;
  /** Where the cluster sits, in canvas pixels: its bottom-right corner. */
  right: number;
  bottom: number;
  onFit: () => void;
  onOut: () => void;
  onIn: () => void;
  onReset: () => void;
}

/** Sticky, zero-size anchor so the cluster stays put while the canvas scrolls. */
export function ZoomControls(p: ZoomControlsProps) {
  return (
    <div className="flow-zoom-anchor">
      <div
        className="flow-zoom"
        role="group"
        aria-label="Zoom"
        data-testid="flow-zoom"
        style={{ left: p.right, top: p.bottom }}
      >
        <button
          type="button"
          data-testid="flow-zoom-fit"
          aria-label="Fit to panel"
          onClick={p.onFit}
        >
          Fit
        </button>
        <button
          type="button"
          data-testid="flow-zoom-out"
          aria-label="Zoom out"
          disabled={!canZoomOut(p.scale)}
          onClick={p.onOut}
        >
          −
        </button>
        <span className="flow-zoom-level" data-testid="flow-zoom-level" aria-live="polite">
          {Math.round(p.scale * 100)}%
        </span>
        <button
          type="button"
          data-testid="flow-zoom-in"
          aria-label="Zoom in"
          disabled={!canZoomIn(p.scale)}
          onClick={p.onIn}
        >
          +
        </button>
        <button
          type="button"
          data-testid="flow-zoom-reset"
          aria-label="Zoom to 100%"
          onClick={p.onReset}
        >
          100%
        </button>
      </div>
    </div>
  );
}
