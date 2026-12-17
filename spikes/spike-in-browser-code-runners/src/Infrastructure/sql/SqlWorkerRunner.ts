import type { CodeRunnerPort, RunRequest, RunnerState } from '../../Application/Ports/CodeRunnerPort';
import type { RunResult } from '../../Domain/RunResult';
import { WorkerSession } from '../WorkerSession';

export class SqlWorkerRunner implements CodeRunnerPort {
  readonly language = 'sql' as const;
  private readonly session = new WorkerSession(() => new Worker(new URL('./sql.worker.ts', import.meta.url), { type: 'module' }));

  state(): RunnerState {
    return this.session.state();
  }

  load(): Promise<number> {
    return this.session.load();
  }

  run({ code, setup, timeoutMs }: RunRequest): Promise<RunResult> {
    return this.session.run({ code, setup }, timeoutMs);
  }

  dispose(): void {
    this.session.reset();
  }
}
