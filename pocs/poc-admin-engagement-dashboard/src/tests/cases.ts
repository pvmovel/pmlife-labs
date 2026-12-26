// Os casos de cases/ (os mesmos do PHP, em php/verify): o formato curto vira o curso e os alunos do Domain.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Cohort, Course, EnrollmentStatus, Learner, Moment, Viewer, Visibility } from '../Domain/Engagement';

export interface Group {
  readonly count: number;
  readonly name: string;
  readonly cohortId: number | null;
  readonly status: EnrollmentStatus;
  readonly lastActivity: Moment | null;
  readonly completed: readonly string[];
}

export interface ShortCourse {
  readonly id: string;
  readonly phases: readonly { readonly id: string; readonly missions: readonly string[] }[];
}

export type Case =
  | {
      readonly kind: 'report';
      readonly description: string;
      readonly now: Moment;
      readonly course: ShortCourse;
      readonly cohorts: readonly Cohort[];
      readonly cohortId?: number;
      readonly learners: readonly Group[];
      readonly expect: {
        readonly summary: Record<string, number>;
        readonly funnel: readonly (readonly [number, number])[];
        readonly stop: unknown;
        readonly cohorts: readonly unknown[];
        readonly learners?: readonly (readonly [string, number | null, Moment | null])[];
      };
    }
  | { readonly kind: 'percent'; readonly description: string; readonly pairs: readonly (readonly [number, number, number])[] }
  | { readonly kind: 'visibility'; readonly description: string; readonly checks: readonly (readonly [Viewer, string, Visibility])[] }
  | { readonly kind: 'csv'; readonly description: string; readonly rows: readonly (readonly (string | number)[])[]; readonly expect: string };

// O Vitest roda na pasta da PoC (o jsdom troca o import.meta.url por um http://).
const DIR = join(process.cwd(), 'cases');

export const CASES: readonly (readonly [string, Case])[] = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => [f, JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Case]);

const text = (id: string) => ({ 'pt-BR': id, 'en-US': id });

/** O curso curto do caso, com os títulos iguais aos ids. */
export const courseOf = (c: ShortCourse): Course => ({
  id: c.id,
  title: text(c.id),
  phases: c.phases.map((p) => ({ id: p.id, title: text(p.id), missions: p.missions.map((m) => ({ id: m, title: text(m) })) })),
});

/** Cada grupo vira N alunos, "Nome 01", "Nome 02"…, com ids em sequência. */
export const learnersOf = (groups: readonly Group[]): Learner[] => {
  let id = 0;
  return groups.flatMap((g) =>
    Array.from({ length: g.count }, (_, i) => ({ id: ++id, name: `${g.name} ${String(i + 1).padStart(2, '0')}`, cohortId: g.cohortId, status: g.status, lastActivity: g.lastActivity, completed: g.completed })),
  );
};
