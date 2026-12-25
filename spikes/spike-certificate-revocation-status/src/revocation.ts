// As regras da revogação do certificado (US98), em TypeScript puro. O PHP tem as mesmas, em
// php/Revocation/RevocationRules.php, e os dois lados rodam os casos de cases/.
//
// - Quem pode: só o master da instituição do certificado, e o master da plataforma com ela em foco.
// - Os motivos: estorno do pagamento, fraude acadêmica ou erro de emissão. Nunca a inadimplência (Lei 9.870/1999,
//   art. 6º): ela não está na lista, e qualquer motivo fora dela é recusado.
// - A nota é opcional, até 280 letras, e fica só na auditoria.
// - O motivo nunca sai do admin: a página pública, o Open Badges e a Secretaria do aluno só dizem "revogado em <data>".

/** Os motivos aceitos. A inadimplência fica de fora de propósito. */
export const REASONS = ['chargeback', 'academic_fraud', 'issuance_error'] as const;
export type Reason = (typeof REASONS)[number];

/** O limite da nota, em letras (pontos de código), como o mb_strlen do PHP. */
export const MAX_NOTE = 280;

/** Quem pede: a instituição (a da sessão, ou a que o master da plataforma pôs em foco) e o papel nela. */
export interface Actor {
  readonly tenant: number;
  readonly tenantRole: string;
  readonly platform: boolean;
}

/** O certificado como o banco guarda: a instituição e a revogação (as duas colunas novas). */
export interface Certificate {
  readonly tenant: number;
  /** A data e a hora da revogação, em UTC ("AAAA-MM-DD hh:mm:ss"), ou null quando vale. */
  readonly revokedAt: string | null;
  readonly revokedReason: string | null;
}

export type Problem = 'FORBIDDEN' | 'ALREADY_REVOKED' | 'NOT_REVOKED' | 'REASON_INVALID' | 'NOTE_INVALID' | 'NOTE_TOO_LONG';

/** Pode revogar e desfazer: o master da instituição dela, ou o master da plataforma com ela em foco. */
export const canManage = (actor: Actor, cert: Certificate): boolean => actor.tenant === cert.tenant && (actor.platform || actor.tenantRole === 'tenant_admin');

/** O problema de revogar, ou null. A ordem: quem pede, a situação, o motivo e a nota. */
export function revokeProblem(actor: Actor, cert: Certificate, input: { reason?: unknown; note?: unknown }): Problem | null {
  if (!canManage(actor, cert)) return 'FORBIDDEN';
  if (cert.revokedAt !== null) return 'ALREADY_REVOKED';
  if (typeof input.reason !== 'string' || !(REASONS as readonly string[]).includes(input.reason)) return 'REASON_INVALID';
  if (input.note !== undefined && input.note !== null) {
    if (typeof input.note !== 'string') return 'NOTE_INVALID';
    if ([...input.note.trim()].length > MAX_NOTE) return 'NOTE_TOO_LONG';
  }
  return null;
}

/** O problema de desfazer a revogação, ou null. */
export function unrevokeProblem(actor: Actor, cert: Certificate): Problem | null {
  if (!canManage(actor, cert)) return 'FORBIDDEN';
  return cert.revokedAt === null ? 'NOT_REVOKED' : null;
}

/** A situação pública (a página de verificação e o Open Badges): só a data, nunca o motivo. */
export type PublicView = { status: 'valid' } | { status: 'revoked'; revokedOn: string };

export const publicView = (cert: Certificate): PublicView => (cert.revokedAt === null ? { status: 'valid' } : { status: 'revoked', revokedOn: cert.revokedAt.slice(0, 10) });

/** A Secretaria do aluno: a situação pública e se o link de compartilhar aparece. */
export type StudentView = PublicView & { share: boolean };

export const studentView = (cert: Certificate): StudentView => ({ ...publicView(cert), share: cert.revokedAt === null });
