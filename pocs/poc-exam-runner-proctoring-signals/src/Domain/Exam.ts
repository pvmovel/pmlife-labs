// Domain: as regras do simulado (US99), TypeScript puro e iguais às de php/Exam.php (os mesmos casos de cases/).
//
// O servidor decide tudo pelo relógio dele: a tentativa guarda quando começou, as pausas, a questão atual e desde
// quando ela está aberta, e cada operação primeiro "passa o tempo" até agora (normalize): o fim do tempo da questão a
// fecha e avança; o fim do tempo total envia a prova sozinha, no instante do prazo, com o que foi guardado. A resposta
// tem 2 segundos de tolerância (a rede), e a que chega depois é recusada e vira um sinal. O relógio do aparelho só
// mostra (progressView).
//
// Os sinais de integridade (as saídas da aba, as trocas de aparelho, as respostas atrasadas e os IPs diferentes) são
// indícios para o professor: nenhum muda a nota nem bloqueia o aluno.

/** Prova (o padrão: nada antes do envio) ou estudo (a resposta certa logo depois de cada questão). */
export type ExamMode = 'exam' | 'study';

/** A configuração do simulado, no próprio quiz (os segundos já convertidos). */
export interface ExamConfig {
  readonly allowBack: boolean;
  readonly allowEdit: boolean;
  readonly allowPause: boolean;
  readonly maxPauses: number;
  readonly maxPauseSeconds: number;
  /** `null` = sem limite. */
  readonly totalSeconds: number | null;
  /** `null` = sem limite. */
  readonly perQuestionSeconds: number | null;
  readonly mode: ExamMode;
  readonly blockCopy: boolean;
  readonly passPercent: number;
}

/** A tolerância da resposta depois do prazo (a rede), em segundos. */
export const GRACE_SECONDS = 2;
/** O máximo de saídas da aba aceitas num pedido (um aparelho não infla o contador sozinho). */
export const MAX_EXITS_PER_REQUEST = 20;
/** Quantos IPs diferentes (em hash) a tentativa guarda. */
export const MAX_IPS = 5;

/** A resposta: o id da alternativa (escolha única) ou os ids, em qualquer ordem (múltipla). */
export type AnswerValue = string | readonly string[];

/** Por que a questão fechou: pelo tempo dela, ou porque o aluno saiu dela sem poder voltar. */
export type ClosedBy = 'time' | 'left';

/** Uma questão da tentativa, na ordem sorteada. */
export interface Slot {
  readonly id: string;
  /** Os segundos já gastos nela (as visitas somadas, sem as pausas). */
  readonly spent: number;
  readonly answer: AnswerValue | null;
  readonly answeredAt: number | null;
  readonly flagged: boolean;
  readonly closedBy: ClosedBy | null;
}

/** A tentativa como o servidor a guarda (os instantes em segundos Unix). */
export interface AttemptState {
  readonly startedAt: number;
  readonly pausedSeconds: number;
  readonly pauseStartedAt: number | null;
  readonly pauses: number;
  readonly current: number;
  /** Desde quando a questão atual conta tempo; `null` na pausa e depois do envio. */
  readonly currentSince: number | null;
  readonly slots: readonly Slot[];
  readonly submittedAt: number | null;
  readonly autoSubmitted: boolean;
  /** O aparelho ativo (no produto, o hash da sessão). */
  readonly device: string;
  readonly takeovers: number;
  readonly tabExits: number;
  readonly lateAnswers: number;
  /** Os IPs diferentes, em hash (ADR-007), até MAX_IPS. */
  readonly ips: readonly string[];
}

/** Os códigos de recusa (o estado pode mudar mesmo assim: a resposta atrasada vira sinal). */
export type ExamError =
  | 'EXAM_MOVED'
  | 'ATTEMPT_CLOSED'
  | 'EXAM_TIME_UP'
  | 'QUESTION_TIME_UP'
  | 'EXAM_PAUSED'
  | 'NOT_CURRENT'
  | 'ANSWER_LOCKED'
  | 'BACK_NOT_ALLOWED'
  | 'SKIP_NOT_ALLOWED'
  | 'QUESTION_CLOSED'
  | 'INVALID_QUESTION'
  | 'PAUSE_NOT_ALLOWED'
  | 'PAUSE_LIMIT'
  | 'ALREADY_PAUSED'
  | 'NOT_PAUSED';

/** O resultado de uma operação: a tentativa depois dela e, se recusada, o código. */
export interface Outcome {
  readonly state: AttemptState;
  readonly error: ExamError | null;
}

/** Uma operação do aluno. `exits` são as saídas da aba desde o último pedido; `ip`, o hash do IP. */
export type ExamOp =
  | { readonly op: 'goTo'; readonly index: number }
  | { readonly op: 'answer'; readonly index: number; readonly value: AnswerValue }
  | { readonly op: 'mark'; readonly index: number; readonly flagged: boolean }
  | { readonly op: 'pause' }
  | { readonly op: 'resume' }
  | { readonly op: 'submit' }
  | { readonly op: 'view' };

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const minutes = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v * 60 : null);
const positive = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null);

/** A configuração com os padrões: o quiz sem o bloco `exam` continua o quiz de antes (sem tempo, voltar e editar). */
export function examConfig(raw: Record<string, unknown> = {}): ExamConfig {
  return {
    allowBack: bool(raw.allowBack, true),
    allowEdit: bool(raw.allowEdit, true),
    allowPause: bool(raw.allowPause, false),
    maxPauses: positive(raw.maxPauses) ?? 2,
    maxPauseSeconds: minutes(raw.maxPauseMinutes) ?? 600,
    totalSeconds: minutes(raw.totalMinutes),
    perQuestionSeconds: positive(raw.perQuestionSeconds),
    mode: raw.mode === 'study' ? 'study' : 'exam',
    blockCopy: bool(raw.blockCopy, false),
    passPercent: typeof raw.passPercent === 'number' ? raw.passPercent : 70,
  };
}

/** A tentativa nova: a primeira questão aberta agora, no aparelho que abriu. */
export function startAttempt(ids: readonly string[], device: string, ip: string | null, now: number): AttemptState {
  return {
    startedAt: now,
    pausedSeconds: 0,
    pauseStartedAt: null,
    pauses: 0,
    current: 0,
    currentSince: now,
    slots: ids.map((id) => ({ id, spent: 0, answer: null, answeredAt: null, flagged: false, closedBy: null })),
    submittedAt: null,
    autoSubmitted: false,
    device,
    takeovers: 0,
    tabExits: 0,
    lateAnswers: 0,
    ips: ip === null ? [] : [ip],
  };
}

const replaceSlot = (s: AttemptState, i: number, patch: Partial<Slot>): AttemptState => ({ ...s, slots: s.slots.map((slot, k) => (k === i ? { ...slot, ...patch } : slot)) });

/** Soma à questão atual o tempo desde `currentSince` até `t` (nunca negativo) e recomeça a contagem em `t`. */
function accumulate(s: AttemptState, t: number): AttemptState {
  if (s.currentSince === null) return s;
  const slot = s.slots[s.current];
  return { ...replaceSlot(s, s.current, { spent: slot.spent + Math.max(0, t - s.currentSince) }), currentSince: Math.max(s.currentSince, t) };
}

/** O prazo do tempo total, em segundos Unix (sem limite = infinito). */
function totalDeadline(s: AttemptState, c: ExamConfig): number {
  return c.totalSeconds === null ? Infinity : s.startedAt + s.pausedSeconds + c.totalSeconds;
}

/** A próxima questão aberta depois da atual; sem ela, a primeira aberta antes (se pode voltar); senão, -1. */
function nextOpen(s: AttemptState, c: ExamConfig): number {
  for (let i = s.current + 1; i < s.slots.length; i++) if (s.slots[i].closedBy === null) return i;
  if (c.allowBack) for (let i = 0; i < s.current; i++) if (s.slots[i].closedBy === null) return i;
  return -1;
}

/** Passa o tempo até `t`: a pausa longa volta sozinha, a questão sem tempo fecha e avança, o tempo total envia. */
export function normalize(state: AttemptState, c: ExamConfig, t: number): AttemptState {
  let s = state;
  for (let guard = 0; guard <= s.slots.length + 2; guard++) {
    if (s.submittedAt !== null) return s;
    if (s.pauseStartedAt !== null) {
      const end = s.pauseStartedAt + c.maxPauseSeconds;
      if (t < end) return s;
      s = { ...s, pausedSeconds: s.pausedSeconds + c.maxPauseSeconds, pauseStartedAt: null, currentSince: end };
      continue;
    }
    const since = s.currentSince ?? t;
    const total = totalDeadline(s, c);
    const question = c.perQuestionSeconds === null ? Infinity : since + (c.perQuestionSeconds - s.slots[s.current].spent);
    if (Math.min(total, question) > t) return s;
    if (total <= question) {
      s = accumulate(s, total);
      return { ...s, currentSince: null, submittedAt: total, autoSubmitted: true };
    }
    s = { ...replaceSlot(s, s.current, { spent: c.perQuestionSeconds ?? 0, closedBy: 'time' }), currentSince: question };
    const next = nextOpen(s, c);
    if (next < 0) return { ...s, currentSince: null, submittedAt: question, autoSubmitted: true };
    s = { ...s, current: next };
  }
  return s;
}

/** Soma os sinais do pedido: as saídas da aba (no máximo 20 por pedido) e o IP novo. */
export function addSignals(s: AttemptState, exits: number, ip: string | null): AttemptState {
  const n = Number.isInteger(exits) ? Math.min(MAX_EXITS_PER_REQUEST, Math.max(0, exits)) : 0;
  const ips = ip !== null && !s.ips.includes(ip) && s.ips.length < MAX_IPS ? [...s.ips, ip] : s.ips;
  return n === 0 && ips === s.ips ? s : { ...s, tabExits: s.tabExits + n, ips };
}

/** O aparelho novo assume a prova (a decisão do Pablo): a troca é contada; o mesmo aparelho não conta. */
export function takeover(s: AttemptState, device: string): Outcome {
  if (s.submittedAt !== null) return { state: s, error: 'ATTEMPT_CLOSED' };
  if (s.device === device) return { state: s, error: null };
  return { state: { ...s, device, takeovers: s.takeovers + 1 }, error: null };
}

const fail = (state: AttemptState, error: ExamError): Outcome => ({ state, error });

/**
 * Uma operação do aparelho `device` em `now`. O aparelho que perdeu a prova recebe EXAM_MOVED sem mudar nada; o
 * resto passa o tempo primeiro (a resposta, até `now - 2 s`, a tolerância).
 */
export function apply(state: AttemptState, c: ExamConfig, op: ExamOp, device: string, now: number): Outcome {
  if (device !== state.device) return fail(state, 'EXAM_MOVED');
  if (op.op === 'view') return { state: normalize(state, c, now), error: null };
  if (op.op === 'answer') return answer(state, c, op.index, op.value, now);
  let s = normalize(state, c, now);
  if (s.submittedAt !== null) return fail(s, 'ATTEMPT_CLOSED');
  switch (op.op) {
    case 'goTo': {
      if (!Number.isInteger(op.index) || op.index < 0 || op.index >= s.slots.length) return fail(s, 'INVALID_QUESTION');
      if (s.pauseStartedAt !== null) return fail(s, 'EXAM_PAUSED');
      if (op.index === s.current) return { state: s, error: null };
      if (!c.allowBack && op.index < s.current) return fail(s, 'BACK_NOT_ALLOWED');
      if (!c.allowBack && op.index > s.current + 1) return fail(s, 'SKIP_NOT_ALLOWED');
      if (s.slots[op.index].closedBy !== null) return fail(s, 'QUESTION_CLOSED');
      s = accumulate(s, now);
      // Sem voltar, sair da questão a fecha: ela não pode ser reaberta.
      if (!c.allowBack) s = replaceSlot(s, s.current, { closedBy: 'left' });
      return { state: { ...s, current: op.index, currentSince: now }, error: null };
    }
    case 'mark': {
      if (!Number.isInteger(op.index) || op.index < 0 || op.index >= s.slots.length) return fail(s, 'INVALID_QUESTION');
      return { state: replaceSlot(s, op.index, { flagged: op.flagged }), error: null };
    }
    case 'pause': {
      if (!c.allowPause) return fail(s, 'PAUSE_NOT_ALLOWED');
      if (s.pauseStartedAt !== null) return fail(s, 'ALREADY_PAUSED');
      if (s.pauses >= c.maxPauses) return fail(s, 'PAUSE_LIMIT');
      s = accumulate(s, now);
      return { state: { ...s, pauseStartedAt: now, currentSince: null, pauses: s.pauses + 1 }, error: null };
    }
    case 'resume': {
      if (s.pauseStartedAt === null) return fail(s, 'NOT_PAUSED');
      return { state: { ...s, pausedSeconds: s.pausedSeconds + (now - s.pauseStartedAt), pauseStartedAt: null, currentSince: now }, error: null };
    }
    case 'submit': {
      if (s.pauseStartedAt !== null) s = { ...s, pausedSeconds: s.pausedSeconds + (now - s.pauseStartedAt), pauseStartedAt: null };
      else s = accumulate(s, now);
      return { state: { ...s, currentSince: null, submittedAt: now, autoSubmitted: false }, error: null };
    }
  }
}

function answer(state: AttemptState, c: ExamConfig, index: number, value: AnswerValue, now: number): Outcome {
  // A tolerância: o tempo passa só até now - 2 s; a resposta que chegou nesse intervalo ainda vale.
  let s = normalize(state, c, Math.max(state.startedAt, now - GRACE_SECONDS));
  const late = (code: ExamError): Outcome => fail({ ...s, lateAnswers: s.lateAnswers + 1 }, code);
  // Depois do tempo total, a resposta é atrasada (um sinal); depois do envio do aluno, a tentativa só está fechada.
  if (s.submittedAt !== null) return s.autoSubmitted ? late('EXAM_TIME_UP') : fail(s, 'ATTEMPT_CLOSED');
  if (!Number.isInteger(index) || index < 0 || index >= s.slots.length) return fail(s, 'INVALID_QUESTION');
  if (s.pauseStartedAt !== null) return fail(s, 'EXAM_PAUSED');
  const slot = s.slots[index];
  if (slot.closedBy === 'time') return late('QUESTION_TIME_UP');
  if (index !== s.current) return fail(s, 'NOT_CURRENT');
  if (slot.answer !== null && (!c.allowEdit || c.mode === 'study')) return fail(s, 'ANSWER_LOCKED');
  s = replaceSlot(s, index, { answer: value, answeredAt: now });
  return { state: normalize(s, c, now), error: null };
}

/** O estado de cada questão no mapa. */
export type SlotStatus = 'answered' | 'open' | 'closed';

/** O que a tela mostra agora (o relógio do aparelho só recalcula isto entre um pedido e outro). */
export interface ProgressView {
  readonly status: 'running' | 'paused' | 'submitted';
  readonly current: number;
  readonly remainingTotal: number | null;
  readonly remainingQuestion: number | null;
  readonly remainingPause: number | null;
  readonly pausesLeft: number;
  readonly slots: readonly { readonly status: SlotStatus; readonly flagged: boolean }[];
}

/** O relógio e o mapa em `now`, sem passar o tempo (chame normalize antes, ou use apply com `view`). */
export function progressView(s: AttemptState, c: ExamConfig, now: number): ProgressView {
  const at = s.submittedAt ?? s.pauseStartedAt ?? now;
  const elapsed = at - s.startedAt - s.pausedSeconds;
  const running = s.submittedAt === null && s.pauseStartedAt === null && s.currentSince !== null;
  const spent = s.slots[s.current].spent + (running ? Math.max(0, now - (s.currentSince ?? now)) : 0);
  return {
    status: s.submittedAt !== null ? 'submitted' : s.pauseStartedAt !== null ? 'paused' : 'running',
    current: s.current,
    remainingTotal: c.totalSeconds === null ? null : Math.max(0, c.totalSeconds - elapsed),
    remainingQuestion: c.perQuestionSeconds === null || s.submittedAt !== null ? null : Math.max(0, c.perQuestionSeconds - spent),
    remainingPause: s.pauseStartedAt === null ? null : Math.max(0, s.pauseStartedAt + c.maxPauseSeconds - now),
    pausesLeft: c.allowPause ? Math.max(0, c.maxPauses - s.pauses) : 0,
    slots: s.slots.map((slot) => ({ status: slot.closedBy !== null ? 'closed' : slot.answer !== null ? 'answered' : 'open', flagged: slot.flagged })),
  };
}

/** O gabarito de uma questão (só no servidor). */
export interface AnswerKey {
  readonly id: string;
  readonly kind: 'single' | 'multiple';
  readonly key: AnswerValue;
  /** A sala que ensina o assunto, se a questão aponta uma. */
  readonly roomRef?: RoomRef;
}

/** A sala do assunto: a fase e o prédio, como o tour guiado da vitrine já leva até eles. */
export interface RoomRef {
  readonly phaseId: string;
  readonly building: string;
}

/** Certo? A múltipla compara os conjuntos (a ordem não importa); a resposta vazia ou de outro tipo é errada. */
export function isCorrect(q: AnswerKey, value: AnswerValue | null): boolean {
  if (value === null) return false;
  if (q.kind === 'single') return typeof value === 'string' && value === q.key;
  if (typeof value === 'string' || typeof q.key === 'string') return false;
  const given = [...new Set(value)].sort();
  const key = [...q.key].sort();
  return given.length === key.length && given.every((v, i) => v === key[i]);
}

/** A nota da tentativa e as salas para revisar (as das questões erradas ou sem resposta, sem repetir, na ordem). */
export interface Grade {
  readonly correct: number;
  readonly total: number;
  readonly score: number;
  readonly passed: boolean;
  readonly results: readonly { readonly id: string; readonly correct: boolean }[];
  readonly rooms: readonly RoomRef[];
}

export function grade(keys: readonly AnswerKey[], slots: readonly Slot[], passPercent: number): Grade {
  const byId = new Map(keys.map((k) => [k.id, k]));
  const results = slots.map((slot) => {
    const key = byId.get(slot.id);
    return { id: slot.id, correct: key !== undefined && isCorrect(key, slot.answer) };
  });
  const correct = results.filter((r) => r.correct).length;
  const total = slots.length;
  const rooms: RoomRef[] = [];
  for (const r of results) {
    const ref = byId.get(r.id)?.roomRef;
    if (r.correct || ref === undefined) continue;
    if (!rooms.some((x) => x.phaseId === ref.phaseId && x.building === ref.building)) rooms.push(ref);
  }
  return { correct, total, score: total === 0 ? 0 : Math.floor((correct * 100) / total), passed: total > 0 && correct * 100 >= passPercent * total, results, rooms };
}

/** Um sinal de integridade para o professor: o que aconteceu e quantas vezes (nunca um veredito). */
export interface Signal {
  readonly code: 'tab-exits' | 'device-switches' | 'late-answers' | 'ip-changes';
  readonly count: number;
}

/** Os sinais da tentativa, só os que aconteceram. */
export function signalsOf(s: AttemptState): Signal[] {
  const all: Signal[] = [
    { code: 'tab-exits', count: s.tabExits },
    { code: 'device-switches', count: s.takeovers },
    { code: 'late-answers', count: s.lateAnswers },
    { code: 'ip-changes', count: Math.max(0, s.ips.length - 1) },
  ];
  return all.filter((x) => x.count > 0);
}
