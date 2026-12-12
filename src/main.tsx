import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'dockview/dist/styles/dockview.css';
import './theme/index.css';
import App from './App';
import { bootstrap } from './state';
import { dashboardPath, overviewEntry } from './shell/home';
import { Overview } from './features/queue/Overview';

const overview = overviewEntry(location);
if (!overview) {
  if (location.pathname === '/' && dashboardPath !== '/')
    history.replaceState(history.state, '', dashboardPath + location.search + location.hash);
  void bootstrap();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>{overview ? <Overview /> : <App />}</StrictMode>,
);
