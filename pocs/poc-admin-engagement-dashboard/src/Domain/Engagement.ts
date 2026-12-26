// Domain: as regras do painel de engajamento (US80), em TypeScript puro. O PHP tem as mesmas regras em
// php/Engagement.php, e os dois lados rodam os casos de cases/. Nada aqui rastreia o aluno: tudo sai do que o servidor
// já guarda (as conclusões de missão, o quiz, os flashcards e o chat, com a data, e as matrículas com a turma).

/** Um momento do servidor, em UTC: "AAAA-MM-DD hh:mm:ss". */
export type Moment = string;

export type Locale = 'pt-BR' | 'en-US';
export type Text = Readonly<Record<Locale, string>>;

export interface Mission {
  readonly id: string;
  readonly title: Text;
}

export interface Phase {
  readonly id: string;
  readonly title: Text;
  readonly missions: readonly Mission[];
}

export interface Course {
  readonly id: string;
  readonly title: Text;
  readonly phases: readonly Phase[];
}

export interface Cohort {
  readonly id: number;
  readonly slug: string;
}

export type EnrollmentStatus = 'active' | 'pending' | 'rejected';

/** Um aluno matriculado no curso (a equipe fica de fora), com a última ação e as missões concluídas. */
export interface Learner {
  readonly id: number;
  readonly name: string;
  readonly cohortId: number | null;
  readonly status: EnrollmentStatus;
  readonly lastActivity: Moment | null;
  readonly completed: readonly string[];
}

/** As duas janelas do aluno ativo, em dias. */
export const WINDOWS = [7, 30] as const;

const DAY_MS = 86_400_000;
const MOMENT = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;

/** O momento em milissegundos (UTC); fora do formato, null. */
export function momentMs(m: Moment): number | null {
  const p = MOMENT.exec(m);
  return p ? Date.UTC(+p[1], +p[2] - 1, +p[3], +p[4], +p[5], +p[6]) : null;
}

/** Ativo nos últimos N dias: a última ação no intervalo [agora − N dias, agora]. A ação "no futuro" não conta. */
export function isActive(lastActivity: Moment | null, now: Moment, days: number): boolean {
  const t = lastActivity === null ? null : momentMs(lastActivity);
  const n = momentMs(now);
  return t !== null && n !== null && t <= n && t >= n - days * DAY_MS;
}

/** As fases que o aluno concluiu em sequência (todas as missões da fase e das anteriores); a fase sem missão passa. */
export function phasesDone(course: Course, completed: readonly string[]): number {
  const done = new Set(completed);
  let k = 0;
  while (k < course.phases.length && course.phases[k].missions.every((m) => done.has(m.id))) k++;
  return k;
}

/** Um percentual inteiro (arredondado para cima a partir de ,5); sem base, 0. */
export function percent(part: number, whole: number): number {
  return whole <= 0 ? 0 : Math.floor((part * 100) / whole + 0.5);
}

export interface Summary {
  readonly enrolled: number;
  readonly pending: number;
  readonly active7: number;
  readonly active30: number;
  readonly completed: number;
  readonly completedPercent: number;
}

export interface FunnelStep {
  readonly phaseId: string;
  readonly completed: number;
  readonly percent: number;
}

export interface StopPoint {
  readonly phaseId: string;
  /** Quantos chegaram à fase (concluíram a anterior, ou todos os matriculados na primeira). */
  readonly reached: number;
  readonly completed: number;
  readonly dropPercent: number;
  /** A missão em que mais alunos pararam, dentro da fase (a primeira que falta a cada um), ou null. */
  readonly mission: { readonly id: string; readonly stuck: number } | null;
}

export interface CohortRow {
  readonly cohortId: number;
  readonly enrolled: number;
  readonly active7: number;
  readonly active30: number;
  readonly completedByPhase: readonly number[];
}

export interface LearnerRow {
  readonly name: string;
  /** A fase em que o aluno está (o índice), ou null se concluiu o curso. */
  readonly phase: number | null;
  readonly lastActivity: Moment | null;
}

export interface Report {
  readonly summary: Summary;
  readonly funnel: readonly FunnelStep[];
  readonly stop: StopPoint | null;
  readonly cohorts: readonly CohortRow[];
  readonly learners: readonly LearnerRow[];
}

/**
 * O ponto de parada: a fase em que mais alunos pararam (a maior queda, em alunos, em relação à fase anterior; no empate,
 * a mais cedo). Em número e não em percentual: a última fase, a que poucos chegam, não vira a parada por um aluno.
 */
export function stopPoint(course: Course, enrolled: readonly Learner[]): StopPoint | null {
  const done = enrolled.map((l) => phasesDone(course, l.completed));
  let best: StopPoint | null = null;
  let bestLost = 0;
  course.phases.forEach((phase, k) => {
    const reached = done.filter((d) => d >= k).length;
    const completed = done.filter((d) => d > k).length;
    if (reached - completed > bestLost) {
      bestLost = reached - completed;
      best = { phaseId: phase.id, reached, completed, dropPercent: percent(reached - completed, reached), mission: stuckMission(phase, enrolled.filter((_, i) => done[i] === k)) };
    }
  });
  return best;
}

/** Entre quem parou na fase, a missão que mais falta primeiro (na ordem da fase; no empate, a mais cedo). */
function stuckMission(phase: Phase, stopped: readonly Learner[]): StopPoint['mission'] {
  const counts = new Map<string, number>();
  for (const l of stopped) {
    const done = new Set(l.completed);
    const first = phase.missions.find((m) => !done.has(m.id));
    if (first) counts.set(first.id, (counts.get(first.id) ?? 0) + 1);
  }
  let out: StopPoint['mission'] = null;
  for (const m of phase.missions) {
    const n = counts.get(m.id) ?? 0;
    if (n > 0 && (out === null || n > out.stuck)) out = { id: m.id, stuck: n };
  }
  return out;
}

const byMoment = (a: LearnerRow, b: LearnerRow): number => {
  if (a.lastActivity !== b.lastActivity) {
    if (a.lastActivity === null) return -1;
    if (b.lastActivity === null) return 1;
    return a.lastActivity < b.lastActivity ? -1 : 1;
  }
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
};

/**
 * O painel de um curso (e, com `cohortId`, de uma turma): os números, o funil por fase, o ponto de parada, as turmas e a
 * lista por aluno, de quem está parado há mais tempo para o mais recente. A matrícula pendente só entra na contagem.
 */
export function report(course: Course, cohorts: readonly Cohort[], learners: readonly Learner[], now: Moment, cohortId: number | null = null): Report {
  const scoped = cohortId === null ? learners : learners.filter((l) => l.cohortId === cohortId);
  const enrolled = scoped.filter((l) => l.status === 'active');
  const done = enrolled.map((l) => phasesDone(course, l.completed));
  const finished = done.filter((d) => d === course.phases.length).length;
  const count = (list: readonly Learner[], days: number) => list.filter((l) => isActive(l.lastActivity, now, days)).length;
  return {
    summary: {
      enrolled: enrolled.length,
      pending: scoped.filter((l) => l.status === 'pending').length,
      active7: count(enrolled, 7),
      active30: count(enrolled, 30),
      completed: finished,
      completedPercent: percent(finished, enrolled.length),
    },
    funnel: course.phases.map((p, k) => {
      const n = done.filter((d) => d > k).length;
      return { phaseId: p.id, completed: n, percent: percent(n, enrolled.length) };
    }),
    stop: stopPoint(course, enrolled),
    cohorts: cohorts
      .filter((c) => cohortId === null || c.id === cohortId)
      .map((c) => {
        const inCohort = enrolled.filter((l) => l.cohortId === c.id);
        const d = inCohort.map((l) => phasesDone(course, l.completed));
        return { cohortId: c.id, enrolled: inCohort.length, active7: count(inCohort, 7), active30: count(inCohort, 30), completedByPhase: course.phases.map((_, k) => d.filter((x) => x > k).length) };
      }),
    learners: enrolled
      .map((l, i) => ({ name: l.name, phase: done[i] === course.phases.length ? null : done[i], lastActivity: l.lastActivity }))
      .sort(byMoment),
  };
}

/** Quem vê o painel: o master da instituição; na equipe do curso, o autor e o tutor. */
export interface Viewer {
  readonly tenantRole: 'tenant_admin' | 'tutor' | 'student';
  readonly courseRoles: Readonly<Record<string, 'author' | 'tutor'>>;
}

export type Visibility = 'none' | 'aggregate' | 'learners';

/**
 * O que o papel vê de um curso: o master e o tutor (da instituição ou do curso) veem a lista por aluno; o autor do curso,
 * só os números; o aluno e quem não é da equipe do curso, nada.
 */
export function visibility(viewer: Viewer, courseId: string): Visibility {
  if (viewer.tenantRole === 'tenant_admin' || viewer.tenantRole === 'tutor') return 'learners';
  const role = viewer.courseRoles[courseId];
  return role === 'tutor' ? 'learners' : role === 'author' ? 'aggregate' : 'none';
}

/** O relatório como o papel pode ver: sem a lista por aluno no "aggregate"; no "none", null. */
export function forViewer(r: Report, v: Visibility): Report | null {
  return v === 'none' ? null : v === 'aggregate' ? { ...r, learners: [] } : r;
}

/** Uma célula do CSV: o texto que começa com = + - @ (ou tab e CR) ganha o apóstrofo, contra a fórmula no Excel. */
export function csvCell(value: string | number): string {
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** O CSV (separado por ponto e vírgula, como o Excel em português abre), linhas com CRLF. */
export function engagementCsv(rows: readonly (readonly (string | number)[])[]): string {
  return rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
