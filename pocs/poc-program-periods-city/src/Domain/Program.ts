// O Programa (US73, ADR-043): a graduação, a formação ou a trilha que junta disciplinas (os cursos de hoje) em períodos,
// com as obrigatórias, as optativas e o mínimo delas, os pré-requisitos e a carga horária. TypeScript puro, igual ao
// php/Program.php: os casos de cases/ rodam nos dois lados.

export const LOCALES = ['pt-BR', 'en-US'] as const;
export type Locale = (typeof LOCALES)[number];
export type LocalizedText = Readonly<Record<Locale, string>>;

export const ENROLLMENT_RULES = ['free', 'approval', 'code'] as const;
export type EnrollmentRule = (typeof ENROLLMENT_RULES)[number];

export interface PhaseHours {
  readonly phaseId: string;
  readonly workloadHours: number;
}

/** Uma disciplina do programa: um curso que já existe, com a carga horária (e, se o autor quiser, a de cada fase). */
export interface Discipline {
  readonly courseId: string;
  readonly title: LocalizedText;
  readonly workloadHours: number;
  readonly phases?: readonly PhaseHours[];
}

/** Um período (o bairro da cidade): as obrigatórias, as optativas e quantas optativas o aluno precisa concluir. */
export interface Period {
  readonly id: string;
  readonly title: LocalizedText;
  readonly required: readonly string[];
  readonly electives: readonly string[];
  readonly minElectives: number;
}

export interface ProgramDocument {
  readonly programId: string;
  readonly title: LocalizedText;
  readonly enrollment: EnrollmentRule;
  readonly disciplines: readonly Discipline[];
  readonly periods: readonly Period[];
  /** A disciplina ➔ as que o aluno precisa ter concluído antes; sempre de um período anterior. Sem nenhum, pode faltar. */
  readonly prerequisites?: Readonly<Record<string, readonly string[]>>;
}

export type ProblemCode =
  | 'NOT_AN_OBJECT'
  | 'INVALID_ID'
  | 'INVALID_TITLE'
  | 'INVALID_ENROLLMENT'
  | 'INVALID_DISCIPLINES'
  | 'INVALID_DISCIPLINE'
  | 'INVALID_COURSE_ID'
  | 'DUPLICATE_DISCIPLINE'
  | 'INVALID_WORKLOAD'
  | 'INVALID_PHASES'
  | 'PHASE_HOURS_MISMATCH'
  | 'INVALID_PERIODS'
  | 'INVALID_PERIOD'
  | 'INVALID_PERIOD_ID'
  | 'DUPLICATE_PERIOD'
  | 'INVALID_LIST'
  | 'UNKNOWN_DISCIPLINE'
  | 'INVALID_MIN_ELECTIVES'
  | 'MIN_ELECTIVES_TOO_HIGH'
  | 'EMPTY_PERIOD'
  | 'UNPLACED_DISCIPLINE'
  | 'INVALID_PREREQUISITES'
  | 'PREREQUISITE_CYCLE'
  | 'PREREQUISITE_NOT_EARLIER';

/** Um problema do documento: o código e onde está (o caminho com pontos, como `periods.1.minElectives`). */
export interface Problem {
  readonly code: ProblemCode;
  readonly at: string;
}

export const LIMITS = { periods: 12, perList: 12, disciplines: 60, phases: 30, hours: 2000, title: 80 } as const;

/** Começa com letra (a chave do JSON nunca vira número no PHP), minúsculas, números e hífens. */
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isSlug = (v: unknown): v is string => typeof v === 'string' && v.length >= 2 && v.length <= 40 && SLUG.test(v);
const isHours = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= LIMITS.hours;
const isText = (v: unknown): boolean =>
  isObj(v) && Object.keys(v).length === LOCALES.length && LOCALES.every((l) => typeof v[l] === 'string' && (v[l] as string).trim() !== '' && [...(v[l] as string)].length <= LIMITS.title);
const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= LIMITS.perList && v.every((x) => typeof x === 'string');

/**
 * Valida o documento do programa como chega do editor (qualquer JSON). A ordem dos problemas é a das verificações e é
 * a mesma do PHP; a lista vazia quer dizer que o documento pode ser publicado.
 */
export function validateProgram(input: unknown): Problem[] {
  if (!isObj(input)) return [{ code: 'NOT_AN_OBJECT', at: '' }];
  const out: Problem[] = [];
  const add = (code: ProblemCode, at: string) => out.push({ code, at });

  if (!isSlug(input.programId)) add('INVALID_ID', 'programId');
  if (!isText(input.title)) add('INVALID_TITLE', 'title');
  if (typeof input.enrollment !== 'string' || !(ENROLLMENT_RULES as readonly string[]).includes(input.enrollment)) add('INVALID_ENROLLMENT', 'enrollment');

  // O catálogo: as disciplinas do programa, cada uma uma vez.
  const known = new Set<string>();
  /** A disciplina ➔ a posição dela no catálogo. */
  const catalog = new Map<string, number>();
  const disciplines = Array.isArray(input.disciplines) && input.disciplines.length >= 1 && input.disciplines.length <= LIMITS.disciplines ? input.disciplines : null;
  if (disciplines === null) add('INVALID_DISCIPLINES', 'disciplines');
  (disciplines ?? []).forEach((d: unknown, i) => {
    const at = `disciplines.${i}`;
    if (!isObj(d)) return add('INVALID_DISCIPLINE', at);
    if (!isSlug(d.courseId)) add('INVALID_COURSE_ID', `${at}.courseId`);
    else if (known.has(d.courseId)) add('DUPLICATE_DISCIPLINE', `${at}.courseId`);
    else {
      known.add(d.courseId);
      catalog.set(d.courseId, i);
    }
    if (!isText(d.title)) add('INVALID_TITLE', `${at}.title`);
    if (!isHours(d.workloadHours)) add('INVALID_WORKLOAD', `${at}.workloadHours`);
    if (d.phases !== undefined) {
      const phases = d.phases;
      if (!validPhases(phases)) add('INVALID_PHASES', `${at}.phases`);
      else if (isHours(d.workloadHours) && phases.reduce((s, p) => s + p.workloadHours, 0) !== d.workloadHours) add('PHASE_HOURS_MISMATCH', `${at}.phases`);
    }
  });

  // Os períodos: cada disciplina do catálogo em um lugar só.
  const periodOf = new Map<string, number>();
  const periodIds = new Set<string>();
  const periods = Array.isArray(input.periods) && input.periods.length >= 1 && input.periods.length <= LIMITS.periods ? input.periods : null;
  if (periods === null) add('INVALID_PERIODS', 'periods');
  (periods ?? []).forEach((p: unknown, i) => {
    const at = `periods.${i}`;
    if (!isObj(p)) return add('INVALID_PERIOD', at);
    if (!isSlug(p.id)) add('INVALID_PERIOD_ID', `${at}.id`);
    else if (periodIds.has(p.id)) add('DUPLICATE_PERIOD', `${at}.id`);
    else periodIds.add(p.id);
    if (!isText(p.title)) add('INVALID_TITLE', `${at}.title`);
    const lists: Record<'required' | 'electives', string[]> = { required: [], electives: [] };
    for (const key of ['required', 'electives'] as const) {
      const list = p[key];
      if (!isStringList(list)) {
        add('INVALID_LIST', `${at}.${key}`);
        continue;
      }
      lists[key] = list;
      list.forEach((courseId, j) => {
        if (!known.has(courseId)) add('UNKNOWN_DISCIPLINE', `${at}.${key}.${j}`);
        else if (periodOf.has(courseId)) add('DUPLICATE_DISCIPLINE', `${at}.${key}.${j}`);
        else periodOf.set(courseId, i);
      });
    }
    if (!Number.isInteger(p.minElectives) || (p.minElectives as number) < 0) add('INVALID_MIN_ELECTIVES', `${at}.minElectives`);
    else if ((p.minElectives as number) > lists.electives.length) add('MIN_ELECTIVES_TOO_HIGH', `${at}.minElectives`);
    if (lists.required.length === 0 && lists.electives.length === 0) add('EMPTY_PERIOD', at);
  });
  if (periods !== null) catalog.forEach((i, courseId) => periodOf.has(courseId) || add('UNPLACED_DISCIPLINE', `disciplines.${i}`));

  // Os pré-requisitos: de disciplinas conhecidas, sem círculo e sempre de um período anterior.
  const raw = input.prerequisites;
  if (raw === undefined || (Array.isArray(raw) && raw.length === 0)) return out;
  if (!isObj(raw)) {
    add('INVALID_PREREQUISITES', 'prerequisites');
    return out;
  }
  const graph = new Map<string, string[]>();
  for (const [key, list] of Object.entries(raw)) if (known.has(key) && isStringList(list)) graph.set(key, list.filter((x) => known.has(x)));
  const reaches = (from: string, to: string): boolean => {
    const seen = new Set<string>();
    const queue = [from];
    while (queue.length) {
      const cur = queue.shift()!;
      if (cur === to) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      queue.push(...(graph.get(cur) ?? []));
    }
    return false;
  };
  for (const [key, list] of Object.entries(raw)) {
    const at = `prerequisites.${key}`;
    if (!known.has(key)) {
      add('UNKNOWN_DISCIPLINE', at);
      continue;
    }
    if (!isStringList(list) || list.length === 0 || new Set(list).size !== list.length) {
      add('INVALID_LIST', at);
      continue;
    }
    list.forEach((req, j) => {
      if (!known.has(req)) add('UNKNOWN_DISCIPLINE', `${at}.${j}`);
      else if (reaches(req, key)) add('PREREQUISITE_CYCLE', `${at}.${j}`);
      else if (periodOf.has(req) && periodOf.has(key) && periodOf.get(req)! >= periodOf.get(key)!) add('PREREQUISITE_NOT_EARLIER', `${at}.${j}`);
    });
  }
  return out;
}

/** As fases: de 1 a 30, cada uma só com o id (sem repetir) e as horas. */
function validPhases(phases: unknown): phases is PhaseHours[] {
  if (!Array.isArray(phases) || phases.length < 1 || phases.length > LIMITS.phases) return false;
  const ids = new Set<string>();
  for (const p of phases as unknown[]) {
    if (!isObj(p) || Object.keys(p).length !== 2 || !isSlug(p.phaseId) || ids.has(p.phaseId) || !isHours(p.workloadHours)) return false;
    ids.add(p.phaseId);
  }
  return true;
}

const hoursOf = (doc: ProgramDocument) => new Map(doc.disciplines.map((d) => [d.courseId, d.workloadHours]));

/** As horas mínimas para concluir: as obrigatórias e, em cada período, as optativas mais curtas até o mínimo. */
export function minimumHours(doc: ProgramDocument): number {
  const hours = hoursOf(doc);
  return doc.periods.reduce((sum, p) => {
    const required = p.required.reduce((s, c) => s + (hours.get(c) ?? 0), 0);
    const shortest = p.electives.map((c) => hours.get(c) ?? 0).sort((a, b) => a - b).slice(0, p.minElectives);
    return sum + required + shortest.reduce((s, h) => s + h, 0);
  }, 0);
}

/**
 * Onde a disciplina está para o aluno:
 * - `done`: concluída (também a que ele fez sozinha antes de se matricular: o aproveitamento);
 * - `enroll`: sem a matrícula no programa;
 * - `locked`: falta o pré-requisito (o servidor recusa as missões dela);
 * - `available`: pode fazer.
 */
export type DisciplineState = 'done' | 'enroll' | 'locked' | 'available';

export interface DisciplineStatus {
  readonly courseId: string;
  readonly periodId: string;
  readonly kind: 'required' | 'elective';
  readonly state: DisciplineState;
  /** Os pré-requisitos que faltam, na ordem do documento. */
  readonly missing: readonly string[];
  readonly hours: number;
}

export interface PeriodStatus {
  readonly id: string;
  readonly missingRequired: readonly string[];
  readonly electivesDone: readonly string[];
  /** As optativas concluídas que contam: até o mínimo do período. */
  readonly electivesCounted: number;
  readonly minElectives: number;
  readonly complete: boolean;
}

export interface ProgramStatus {
  readonly enrolled: boolean;
  readonly disciplines: readonly DisciplineStatus[];
  readonly periods: readonly PeriodStatus[];
  readonly complete: boolean;
  /** O certificado do programa: concluído e matriculado. */
  readonly certificate: boolean;
  /** As horas das disciplinas do programa que o aluno concluiu (todas: as optativas além do mínimo também). */
  readonly hours: number;
  readonly minimumHours: number;
}

/** A situação do aluno no programa, a partir das disciplinas que ele concluiu (ids fora do programa não contam). */
export function programStatus(doc: ProgramDocument, completed: readonly string[], enrolled: boolean): ProgramStatus {
  const done = new Set(completed);
  const hours = hoursOf(doc);
  const disciplines: DisciplineStatus[] = [];
  // Sem pré-requisitos, o campo pode faltar; e só as chaves do próprio objeto contam (nunca as do Object.prototype).
  const pre: Readonly<Record<string, readonly string[]>> = doc.prerequisites ?? {};
  const prerequisitesOf = (courseId: string): readonly string[] => (Object.hasOwn(pre, courseId) ? pre[courseId] : []);
  const periods: PeriodStatus[] = doc.periods.map((p) => {
    for (const kind of ['required', 'electives'] as const) {
      for (const courseId of p[kind]) {
        const missing = prerequisitesOf(courseId).filter((r) => !done.has(r));
        const state: DisciplineState = done.has(courseId) ? 'done' : !enrolled ? 'enroll' : missing.length > 0 ? 'locked' : 'available';
        disciplines.push({ courseId, periodId: p.id, kind: kind === 'required' ? 'required' : 'elective', state, missing, hours: hours.get(courseId) ?? 0 });
      }
    }
    const missingRequired = p.required.filter((c) => !done.has(c));
    const electivesDone = p.electives.filter((c) => done.has(c));
    const electivesCounted = Math.min(electivesDone.length, p.minElectives);
    return { id: p.id, missingRequired, electivesDone, electivesCounted, minElectives: p.minElectives, complete: missingRequired.length === 0 && electivesCounted === p.minElectives };
  });
  const complete = periods.every((p) => p.complete);
  return {
    enrolled,
    disciplines,
    periods,
    complete,
    certificate: enrolled && complete,
    hours: disciplines.filter((d) => d.state === 'done').reduce((s, d) => s + d.hours, 0),
    minimumHours: minimumHours(doc),
  };
}
