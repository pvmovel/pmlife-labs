// A porta da tela com o servidor: a situação do aluno (a matrícula, as missões e os certificados) e as ações. O servidor
// decide; a tela só mostra (e calcula o mesmo status com as mesmas regras, para desenhar a cidade antes de cada pedido).
/** Quem a demo mostra: a Bia, sem matrícula, e o Caio, matriculado. */
export const PERSONAS = ['bia', 'caio'] as const;
export type Persona = (typeof PERSONAS)[number];

export type EnrollmentStatus = 'active' | 'pending' | null;

export interface Certificate {
  readonly kind: 'discipline' | 'program';
  /** A disciplina ou o programa. */
  readonly subjectId: string;
  readonly hours: number;
  /** As disciplinas que o certificado lista (no da disciplina, só ela). */
  readonly disciplines: readonly string[];
  /** O código de verificação. */
  readonly code: string;
  readonly issuedAt: string;
}

export interface LearnerState {
  readonly persona: Persona;
  readonly enrollment: EnrollmentStatus;
  /** As missões concluídas, por disciplina. */
  readonly missions: Readonly<Record<string, readonly string[]>>;
  /** As disciplinas concluídas (todas as missões). */
  readonly completed: readonly string[];
  readonly certificates: readonly Certificate[];
}

export type ProgramErrorCode =
  | 'NOT_ENROLLED'
  | 'PREREQUISITE_MISSING'
  | 'DISCIPLINE_NOT_FOUND'
  | 'MISSION_NOT_FOUND'
  | 'INVALID_CODE'
  | 'INVALID_REQUEST'
  | 'UNAVAILABLE'
  | 'INVALID_RESPONSE';

export class ProgramError extends Error {
  constructor(
    readonly code: ProgramErrorCode,
    /** No PREREQUISITE_MISSING, as disciplinas que faltam. */
    readonly missing: readonly string[] = [],
  ) {
    super(code);
  }
}

export interface ProgramPort {
  state(persona: Persona): Promise<LearnerState>;
  enroll(persona: Persona): Promise<LearnerState>;
  mission(persona: Persona, courseId: string, missionId: string): Promise<LearnerState>;
  reset(): Promise<void>;
}
