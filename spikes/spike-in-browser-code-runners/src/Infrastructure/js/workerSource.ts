// O código do worker que roda o JavaScript do aluno. Ele nasce como texto porque é criado dentro do iframe sandbox (de
// origem opaca), por um blob: o worker herda a origem "null" do iframe, sem os cookies, o banco local nem o
// localStorage do site. O `console.*` vira a saída, com teto (um log num laço não enche a memória).
import { MAX_OUTPUT_CHARS } from '../../Domain/RunResult';

export const JS_WORKER_SOURCE = `
const MAX = ${MAX_OUTPUT_CHARS};
let out = '';
let truncated = false;
const show = (v) => {
  if (typeof v === 'string') return v;
  if (v instanceof Error) return v.name + ': ' + v.message;
  if (typeof v === 'function') return '[function ' + (v.name || 'anonymous') + ']';
  if (typeof v === 'bigint') return v + 'n';
  if (v === undefined || typeof v === 'symbol') return String(v);
  try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
};
const write = (...args) => {
  if (truncated) return;
  const line = args.map(show).join(' ') + '\\n';
  if (out.length + line.length > MAX) { out += line.slice(0, MAX - out.length); truncated = true; } else out += line;
};
for (const k of ['log', 'info', 'warn', 'error', 'debug']) console[k] = write;
onmessage = async (e) => {
  const started = performance.now();
  let error;
  try {
    const value = new Function(e.data.code)();
    if (value && typeof value.then === 'function') await value;
  } catch (err) {
    error = err && err.name ? err.name + ': ' + err.message : String(err);
  }
  postMessage({ type: 'done', stdout: out, error, truncated, ms: performance.now() - started });
};
`;

/** O documento do iframe: recebe o código do pai, cria o worker e devolve a resposta dele ao pai. */
export function sandboxDocument(): string {
  const source = JSON.stringify(JS_WORKER_SOURCE).replace(/<\//g, '<\\/');
  return `<!doctype html><meta charset="utf-8"><script>
const source = ${source};
addEventListener('message', (e) => {
  if (e.source !== parent) return;
  let worker;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
  } catch (err) {
    parent.postMessage({ type: 'done', stdout: '', error: 'sandbox: ' + err.message, ms: 0 }, '*');
    return;
  }
  worker.onmessage = (m) => parent.postMessage(m.data, '*');
  worker.onerror = (err) => {
    err.preventDefault();
    parent.postMessage({ type: 'done', stdout: '', error: err.message || 'Error', ms: 0 }, '*');
  };
  worker.postMessage({ code: e.data.code });
});
parent.postMessage({ type: 'ready' }, '*');
</script>`;
}
