// Um worker com limite de tempo: o carregamento (o WASM do SQLite, o Pyodide) acontece uma vez e não conta no limite; a
// execução que passa do limite recebe `terminate()`, o que para até um laço infinito, e o próximo `run` carrega de novo.
// O laço infinito roda no worker, longe da thread da página: o campus continua respondendo durante a espera.
import type { RunnerState } from '../Application/Ports/CodeRunnerPort';
import type { RunResult } from '../Domain/RunResult';

export type WorkerMessage =
  | { type: 'ready' }
  | { type: 'load-error'; message: string }
  | ({ type: 'done'; id: number } & Omit<RunResult, 'timedOut'>);

export class WorkerSession {
  private worker?: Worker;
  private ready?: Promise<number>;
  private loaded = false;
  private seq = 0;
  private readonly pending = new Map<number, (r: RunResult) => void>();

  constructor(
    private readonly create: () => Worker,
    private readonly init: Record<string, unknown> = {},
  ) {}

  state(): RunnerState {
    return this.loaded ? 'ready' : this.ready ? 'loading' : 'idle';
  }

  load(): Promise<number> {
    if (this.loaded) return Promise.resolve(0);
    if (this.ready) return this.ready;
    const started = performance.now();
    const worker = this.create();
    this.worker = worker;
    this.ready = new Promise<number>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
        const msg = e.data;
        if (msg.type === 'ready') {
          this.loaded = true;
          resolve(performance.now() - started);
        } else if (msg.type === 'load-error') {
          reject(new Error(msg.message));
        } else {
          const { id, type: _type, ...rest } = msg;
          void _type;
          this.pending.get(id)?.({ ...rest, timedOut: false });
          this.pending.delete(id);
        }
      };
      worker.onerror = (e) => {
        e.preventDefault();
        const message = e.message || 'worker error';
        if (!this.loaded) reject(new Error(message));
        for (const finish of this.pending.values()) finish({ stdout: '', error: message, timedOut: false, ms: 0 });
        this.reset();
      };
    });
    this.ready.catch(() => this.reset());
    worker.postMessage({ type: 'init', ...this.init });
    return this.ready;
  }

  async run(payload: Record<string, unknown>, timeoutMs: number): Promise<RunResult> {
    await this.load();
    const worker = this.worker as Worker;
    const id = ++this.seq;
    return new Promise<RunResult>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.reset();
        resolve({ stdout: '', timedOut: true, ms: timeoutMs });
      }, timeoutMs);
      this.pending.set(id, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
      worker.postMessage({ type: 'run', id, ...payload });
    });
  }

  reset(): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.ready = undefined;
    this.loaded = false;
    this.pending.clear();
  }
}
