// O ponto de composição: o único lugar que cria o adapter. A API fica ao lado do build: dist/ ➔ ../public/api/.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HttpProgramAdapter } from '../Infrastructure/HttpProgramAdapter';
import { App } from './App';
import './styles.css';

const port = new HttpProgramAdapter(new URL('../public/api/program.php', document.baseURI).href);
const initialLocale = new URLSearchParams(location.search).get('lang') === 'en-US' ? 'en-US' : 'pt-BR';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App port={port} initialLocale={initialLocale} />
  </StrictMode>,
);
