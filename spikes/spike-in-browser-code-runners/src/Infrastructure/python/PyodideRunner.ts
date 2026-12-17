// Python pelo Pyodide (MPL-2.0), hospedado no próprio site em `assets/pyodide-<versão>/`. Pesado (ver o README): só é
// carregado quando o aluno confirma o primeiro download no aparelho (decisão do Pablo, 2026-12-17). Passou do limite, o
// worker recebe `terminate()` e o Pyodide é carregado de novo (do cache do navegador) na próxima execução.
import type { CodeRunnerPort, RunRequest, RunnerState } from '../../Application/Ports/CodeRunnerPort';
import type { RunResult } from '../../Domain/RunResult';
import { WorkerSession } from '../WorkerSession';

export class PyodideRunner implements CodeRunnerPort {
  readonly language = 'python' as const;
  private readonly session: WorkerSession;

  /** @param indexURL a URL absoluta da pasta do Pyodide, terminada em "/". */
  constructor(indexURL: string) {
    this.session = new WorkerSession(() => new Worker(new URL('./python.worker.ts', import.meta.url), { type: 'module' }), { indexURL });
  }

  state(): RunnerState {
    return this.session.state();
  }

  load(): Promise<number> {
    return this.session.load();
  }

  run({ code, timeoutMs }: RunRequest): Promise<RunResult> {
    return this.session.run({ code }, timeoutMs);
  }

  dispose(): void {
    this.session.reset();
  }
}
