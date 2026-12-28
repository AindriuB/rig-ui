import { useTheme } from '../../theme';
import { Mark } from '../../ui';
import './simpleflow.css';

/** Stub: a later task builds the list. */
export function TasksPage() {
  useTheme();
  return (
    <main className="sf">
      <div className="sf-wrap">
        <nav className="sf-nav">
          <Mark />
          <a href="/flow">Flow</a>
        </nav>
        <h1>Tasks</h1>
      </div>
    </main>
  );
}
