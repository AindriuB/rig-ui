import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'dockview/dist/styles/dockview.css';
import './theme/index.css';
import App from './App';
import { bootstrap } from './state';

import { Overview } from './features/queue/Overview';

const overview = location.pathname === '/overview';
if (!overview) void bootstrap();

createRoot(document.getElementById('root')!).render(
  <StrictMode>{overview ? <Overview /> : <App />}</StrictMode>,
);
