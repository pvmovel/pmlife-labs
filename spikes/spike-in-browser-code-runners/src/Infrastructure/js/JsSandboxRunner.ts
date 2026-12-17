// JavaScript: cada execução ganha um iframe novo, `sandbox="allow-scripts"` (sem allow-same-origin: origem opaca), e o
// código roda num worker criado lá dentro. Se passar do limite, o iframe sai da página e leva o worker junto: o laço
// infinito para, e a página nunca travou, porque o laço estava no worker e não na thread da página.
import type { CodeRunnerPort, RunRequest, RunnerState } from '../../Application/Ports/CodeRunnerPort';
import type { RunResult } from '../../Domain/RunResult';
import { sandboxDocument } from './workerSource';

type FrameMessage = { type: 'ready' } | ({ type: 'done' } & Omit<RunResult, 'timedOut'>);

export class JsSandboxRunner implements CodeRunnerPort {
  readonly language = 'javascript' as const;
  private current?: HTMLIFrameElement;

  constructor(private readonly host: HTMLElement = document.body) {}

  state(): RunnerState {
    return 'ready';
  }

  async load(): Promise<number> {
    return 0;
  }

  run({ code, timeoutMs }: RunRequest): Promise<RunResult> {
    this.dispose();
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.dataset.testid = 'js-sandbox';
    frame.style.display = 'none';
    this.current = frame;
    return new Promise<RunResult>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (result: RunResult) => {
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        if (this.current === frame) this.dispose();
        resolve(result);
      };
      const onMessage = (e: MessageEvent<FrameMessage>) => {
        if (e.source !== frame.contentWindow || typeof e.data !== 'object' || e.data === null) return;
        if (e.data.type === 'ready') {
          timer = setTimeout(() => finish({ stdout: '', timedOut: true, ms: timeoutMs }), timeoutMs);
          frame.contentWindow?.postMessage({ code }, '*');
        } else if (e.data.type === 'done') {
          const { type: _type, ...rest } = e.data;
          void _type;
          finish({ ...rest, timedOut: false });
        }
      };
      window.addEventListener('message', onMessage);
      frame.srcdoc = sandboxDocument();
      this.host.appendChild(frame);
    });
  }

  dispose(): void {
    this.current?.remove();
    this.current = undefined;
  }
}
