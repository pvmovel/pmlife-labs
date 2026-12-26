// O ponto de composição: o único lugar que cria o adapter. A API fica ao lado do build: dist/ ➔ ../public/api/.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HttpEngagementAdapter } from '../Infrastructure/HttpEngagementAdapter';
import { App } from './App';
import './styles.css';

const port = new HttpEngagementAdapter(new URL('../public/api/engagement.php', document.baseURI).href);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App port={port} />
  </StrictMode>,
);
