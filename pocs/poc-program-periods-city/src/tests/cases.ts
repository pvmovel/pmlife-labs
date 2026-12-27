// Os casos de cases/ (os mesmos do PHP, em scripts/verify.php): o documento é o programa da escola fictícia com as
// edições do caso (`set` com o caminho em pontos; o índice igual ao tamanho acrescenta), e o status vira uma projeção curta.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import school from '../Content/school.json';
import type { Problem, ProgramDocument, ProgramStatus } from '../Domain/Program';

export type Case =
  | { readonly kind: 'validate'; readonly description: string; readonly input?: unknown; readonly set?: readonly [string, unknown][]; readonly expect: readonly Problem[] }
  | {
      readonly kind: 'status';
      readonly description: string;
      readonly set?: readonly [string, unknown][];
      readonly completed: readonly string[];
      readonly enrolled: boolean;
      readonly expect: Projection;
    };

export interface Projection {
  readonly complete: boolean;
  readonly certificate: boolean;
  readonly hours: number;
  readonly minimumHours: number;
  readonly periods: readonly (readonly [string, readonly string[], number, number, boolean])[];
  readonly states: Readonly<Record<string, string>>;
}

// O Vitest roda na pasta da PoC (o jsdom troca o import.meta.url por um http://).
const DIR = join(process.cwd(), 'cases');

export const CASES: readonly (readonly [string, Case])[] = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => [f, JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Case]);

/** O programa da escola com as edições do caso. */
export function docOf(c: Case): unknown {
  if (c.kind === 'validate' && 'input' in c) return c.input;
  const doc: unknown = structuredClone(school.program);
  for (const [path, value] of c.set ?? []) {
    const parts = path.split('.');
    let node = doc as Record<string, unknown>;
    for (const part of parts.slice(0, -1)) node = node[part] as Record<string, unknown>;
    node[parts[parts.length - 1]] = structuredClone(value);
  }
  return doc;
}

export function project(s: ProgramStatus): Projection {
  return {
    complete: s.complete,
    certificate: s.certificate,
    hours: s.hours,
    minimumHours: s.minimumHours,
    periods: s.periods.map((p) => [p.id, p.missingRequired, p.electivesDone.length, p.electivesCounted, p.complete] as const),
    states: Object.fromEntries(s.disciplines.map((d) => [d.courseId, d.state === 'locked' ? `locked:${d.missing.join(',')}` : d.state])),
  };
}

export const SCHOOL = school.program as ProgramDocument;
