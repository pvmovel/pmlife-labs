// O ponto de composição: o único lugar que cria o adapter. A API fica ao lado do build: dist/ ➔ ../public/api/.
// O aparelho é a aba: um id aleatório no sessionStorage (no produto, a sessão de login). O link "Abrir em outro
// aparelho" abre a demo com ?aparelho=novo, que ganha um id novo e abre o mesmo simulado (e assume a prova).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HttpExamAdapter } from '../Infrastructure/HttpExamAdapter';
import { App } from './App';
import './styles.css';

const KEY = 'poc-exam-device';
const params = new URLSearchParams(location.search);
const fresh = (): string => `aba-${crypto.randomUUID()}`;
let device = sessionStorage.getItem(KEY);
if (device === null || params.get('aparelho') === 'novo') {
  device = fresh();
  sessionStorage.setItem(KEY, device);
}
const autoStart = params.get('aparelho') === 'novo' ? params.get('simulado') : null;
if (params.has('aparelho')) history.replaceState(null, '', location.pathname);

const port = new HttpExamAdapter(new URL('../public/api/exam.php', document.baseURI).href, device);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App port={port} autoStart={autoStart} />
  </StrictMode>,
);
