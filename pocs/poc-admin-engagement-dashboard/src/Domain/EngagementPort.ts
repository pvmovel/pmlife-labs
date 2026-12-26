// A porta do painel: o que a tela pede ao servidor e o que recebe, já filtrado pelo papel.
import type { Cohort, Course, Moment, Report, Text, Visibility } from './Engagement';

export type DemoRole = 'master' | 'author' | 'tutor' | 'student';

export interface EngagementQuery {
  readonly role: DemoRole;
  readonly course: string | null;
  readonly cohort: number | null;
}

export interface EngagementView {
  readonly institution: Text;
  readonly role: DemoRole;
  readonly visibility: Exclude<Visibility, 'none'>;
  readonly courses: readonly { readonly id: string; readonly title: Text }[];
  readonly course: Course;
  readonly cohorts: readonly Cohort[];
  readonly cohortId: number | null;
  readonly now: Moment;
  readonly report: Report;
}

/** O erro do servidor (FORBIDDEN, COURSE_NOT_FOUND, COHORT_NOT_IN_COURSE, UNAVAILABLE…) ou da resposta fora do formato. */
export class EngagementError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export interface EngagementPort {
  load(query: EngagementQuery): Promise<EngagementView>;
}
