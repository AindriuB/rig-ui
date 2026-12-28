import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'dockview/dist/styles/dockview.css';
import './theme/index.css';
import App from './App';
import { bootstrap } from './state';
import { dashboardPath, overviewEntry } from './shell/home';
import { Overview } from './features/queue/Overview';
import { FlowPage } from './features/simpleflow/FlowPage';
import { TasksPage } from './features/simpleflow/TasksPage';
import { simpleEntry } from './features/simpleflow/url';

// The simple pages and Overview never run the dashboard's start-up load.
const simple = simpleEntry(location);
const overview = !simple && overviewEntry(location);
if (!simple && !overview) {
  if (location.pathname === '/' && dashboardPath !== '/')
    history.replaceState(history.state, '', dashboardPath + location.search + location.hash);
  void bootstrap();
}

const page =
  simple === 'flow' ? (
    <FlowPage />
  ) : simple === 'tasks' ? (
    <TasksPage />
  ) : overview ? (
    <Overview />
  ) : (
    <App />
  );

createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>);
