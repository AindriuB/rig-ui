import { stateColour, useTheme } from '../theme';
import './ui.css';

export function StateChip({ state }: { state: string }) {
  const { theme } = useTheme();
  return (
    <span className="ui-chip" data-state={state} style={{ color: stateColour(state, theme) }}>
      {state}
    </span>
  );
}
