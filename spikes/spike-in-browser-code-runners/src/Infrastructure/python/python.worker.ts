// O worker do Python: carrega o Pyodide da pasta versionada do próprio site (nada de CDN, nada no bundle) e roda o
// código do aluno num dicionário de globais novo a cada execução. O `input()` levanta erro (não há teclado no worker).
import type { PyodideAPI } from 'pyodide';
import { MAX_OUTPUT_CHARS } from '../../Domain/RunResult';
import { pythonError } from './traceback';

let py: PyodideAPI | undefined;
let out = '';
let truncated = false;

const write = (text: string) => {
  if (truncated) return;
  const line = `${text}\n`;
  if (out.length + line.length > MAX_OUTPUT_CHARS) {
    out += line.slice(0, MAX_OUTPUT_CHARS - out.length);
    truncated = true;
  } else out += line;
};

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data as { type: 'init'; indexURL: string } | { type: 'run'; id: number; code: string };
  if (msg.type === 'init') {
    try {
      const mod = (await import(/* @vite-ignore */ `${msg.indexURL}pyodide.mjs`)) as typeof import('pyodide');
      py = await mod.loadPyodide({ indexURL: msg.indexURL, stdout: write, stderr: write });
      py.setStdin({ error: true });
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'load-error', message: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  const api = py as PyodideAPI;
  out = '';
  truncated = false;
  const started = performance.now();
  const globals = api.globals.get('dict')();
  let error: string | undefined;
  try {
    await api.runPythonAsync(msg.code, { globals });
  } catch (err) {
    error = pythonError(err instanceof Error ? err.message : String(err));
  } finally {
    globals.destroy();
  }
  self.postMessage({ type: 'done', id: msg.id, stdout: out, error, truncated, ms: performance.now() - started });
};
