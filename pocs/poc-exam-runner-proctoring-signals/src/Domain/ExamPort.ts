// Domain: a porta do simulado (o que a tela pede ao servidor) e as formas que ela recebe. O servidor decide o tempo e
// nunca manda o gabarito no modo prova; no modo estudo, a resposta certa vem só depois de cada questão respondida.
import type { AnswerValue, ExamMode, ProgressView, RoomRef, Signal } from './Exam';

/** A configuração que a tela precisa para desenhar o simulado. */
export interface PublicConfig {
  readonly allowBack: boolean;
  readonly allowEdit: boolean;
  readonly allowPause: boolean;
  readonly maxPauses: number;
  readonly maxPauseSeconds: number;
  readonly totalSeconds: number | null;
  readonly perQuestionSeconds: number | null;
  readonly mode: ExamMode;
  readonly blockCopy: boolean;
}

/** Um simulado na lista. */
export interface ExamSummary {
  readonly id: string;
  readonly title: string;
  readonly questions: number;
  readonly passPercent: number;
  readonly config: PublicConfig;
}

/** Uma questão como o aluno a vê: sem o gabarito. */
export interface QuestionView {
  readonly id: string;
  readonly kind: 'single' | 'multiple';
  readonly prompt: string;
  readonly options: readonly { readonly id: string; readonly text: string }[];
}

/** No modo estudo, a devolutiva logo depois da resposta. */
export interface Feedback {
  readonly correct: boolean;
  readonly key: AnswerValue;
  readonly rationale: string;
}

/** O resultado depois do envio (o do aluno ou o automático). */
export interface ResultView {
  readonly correct: number;
  readonly total: number;
  readonly score: number;
  readonly passed: boolean;
  readonly autoSubmitted: boolean;
  /** `key` (a resposta certa) só no modo estudo. */
  readonly results: readonly { readonly id: string; readonly correct: boolean; readonly rationale: string; readonly key?: AnswerValue }[];
  readonly rooms: readonly RoomRef[];
}

/** A tentativa como o servidor a manda depois de cada pedido. */
export interface AttemptView {
  readonly id: number;
  readonly examId: string;
  readonly title: string;
  readonly config: PublicConfig;
  readonly questions: readonly QuestionView[];
  readonly answers: Readonly<Record<string, AnswerValue>>;
  readonly feedback: Readonly<Record<string, Feedback>>;
  readonly progress: ProgressView;
  readonly result: ResultView | null;
  /** O relógio do servidor no momento da resposta (a tela só conta a partir dele). */
  readonly serverNow: number;
}

/** Uma linha da tela do professor. */
export interface TeacherRow {
  readonly student: string;
  readonly startedAt: number;
  readonly seconds: number;
  readonly status: 'running' | 'submitted';
  readonly autoSubmitted: boolean;
  readonly score: number | null;
  readonly passed: boolean | null;
  readonly signals: readonly Signal[];
}

/** As operações do aluno na tentativa. */
export type ExamAction =
  | { readonly action: 'view' }
  | { readonly action: 'takeover' }
  | { readonly action: 'goTo'; readonly index: number }
  | { readonly action: 'answer'; readonly questionId: string; readonly value: AnswerValue }
  | { readonly action: 'mark'; readonly questionId: string; readonly flagged: boolean }
  | { readonly action: 'pause' }
  | { readonly action: 'resume' }
  | { readonly action: 'submit' };

/** O resultado de um pedido: a tentativa, ou a recusa (com a tentativa como ficou, menos para o aparelho que a perdeu). */
export type Outcome =
  | { readonly ok: true; readonly attempt: AttemptView; readonly resumed: boolean }
  | { readonly ok: false; readonly code: string; readonly attempt: AttemptView | null };

/** O servidor do simulado. `exits` são as saídas da aba desde o último pedido. */
export interface ExamPort {
  exams(lang: string): Promise<readonly ExamSummary[]>;
  start(examId: string, lang: string, exits: number): Promise<Outcome>;
  act(attemptId: number, action: ExamAction, lang: string, exits: number): Promise<Outcome>;
  teacher(examId: string, lang: string): Promise<readonly TeacherRow[]>;
  reset(): Promise<void>;
}
