// O adapter HTTP da demo: GET public/api/program.php?as= e POST com JSON. A resposta é conferida antes de chegar à tela
// (o formato errado vira INVALID_RESPONSE), e o erro do servidor vira ProgramError com o código.
import { PERSONAS, ProgramError, type Certificate, type LearnerState, type Persona, type ProgramErrorCode, type ProgramPort } from '../Domain/ProgramPort';

const CODES: readonly ProgramErrorCode[] = ['NOT_ENROLLED', 'PREREQUISITE_MISSING', 'DISCIPLINE_NOT_FOUND', 'MISSION_NOT_FOUND', 'INVALID_CODE', 'INVALID_REQUEST', 'UNAVAILABLE'];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isCertificate = (c: unknown): c is Certificate =>
  isObj(c) &&
  (c.kind === 'discipline' || c.kind === 'program') &&
  typeof c.subjectId === 'string' &&
  Number.isInteger(c.hours) &&
  isStrings(c.disciplines) &&
  typeof c.code === 'string' &&
  /^[A-F0-9]{12}$/.test(c.code) &&
  typeof c.issuedAt === 'string';

/** Confere a resposta do servidor. */
export function stateOf(body: unknown): LearnerState {
  const d = isObj(body) ? body.data : undefined;
  const ok =
    isObj(d) &&
    (PERSONAS as readonly unknown[]).includes(d.persona) &&
    (d.enrollment === null || d.enrollment === 'active' || d.enrollment === 'pending') &&
    isObj(d.missions) &&
    Object.values(d.missions).every(isStrings) &&
    isStrings(d.completed) &&
    Array.isArray(d.certificates) &&
    d.certificates.every(isCertificate);
  if (!ok) throw new ProgramError('INVALID_RESPONSE');
  return d as unknown as LearnerState;
}

export class HttpProgramAdapter implements ProgramPort {
  constructor(
    private readonly url: string,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
  ) {}

  private async send(init?: RequestInit, query = ''): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetcher(this.url + query, { credentials: 'same-origin', ...init });
    } catch {
      throw new ProgramError('UNAVAILABLE');
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const e = isObj(body) && isObj(body.error) ? body.error : null;
      const code = e && (CODES as readonly unknown[]).includes(e.code) ? (e.code as ProgramErrorCode) : 'UNAVAILABLE';
      throw new ProgramError(code, e && isStrings(e.missing) ? e.missing : []);
    }
    return body;
  }

  private post(payload: Record<string, unknown>): Promise<unknown> {
    return this.send({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  }

  async state(persona: Persona): Promise<LearnerState> {
    return stateOf(await this.send(undefined, `?as=${persona}`));
  }

  async enroll(persona: Persona): Promise<LearnerState> {
    return stateOf(await this.post({ action: 'enroll', as: persona }));
  }

  async mission(persona: Persona, courseId: string, missionId: string): Promise<LearnerState> {
    return stateOf(await this.post({ action: 'mission', as: persona, courseId, missionId }));
  }

  async reset(): Promise<void> {
    await this.post({ action: 'reset' });
  }
}
