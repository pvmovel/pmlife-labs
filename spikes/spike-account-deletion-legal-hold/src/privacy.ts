// As regras da LGPD da US100, em TypeScript puro. O PHP tem as mesmas, em php/LegalHold/PrivacyRules.php, e os dois
// lados rodam os casos de cases/.
//
// - A data de nascimento só na instituição que atende menores; abaixo de 18 anos, o responsável (o nome, o CPF e o
//   aceite). Sem o aceite, a conta fica pendente: entra, mas não se matricula.
// - A exclusão da conta tem 7 dias de carência: entrar de novo nesse prazo cancela. Depois, o Cron apaga.
// - A guarda legal por tipo de documento: o que está em guarda mantém o nome até o prazo vencer (LGPD, art. 16, I);
//   o resto vira "Anônimo #XXXXX" na exclusão.
//
// As datas são texto em UTC ("AAAA-MM-DD" ou "AAAA-MM-DD hh:mm:ss"), como o MySQL as devolve.

/** A carência da exclusão, em dias (decisão do Pablo, 2026-12-27). */
export const GRACE_DAYS = 7;

/** A maioridade (o consentimento do responsável abaixo dela: decisão 8 da especificação comercial). */
export const ADULT_AGE = 18;

/** A versão dos termos de uso e da política de privacidade com as seções novas (menores, exclusão e guarda). */
export const TERMS_VERSION = '2027-01';

/** Os tipos de documento com guarda configurável. O chat e os arquivos não entram: saem sempre na exclusão. */
export const DOC_TYPES = ['academic_record', 'free_course_certificate', 'fiscal'] as const;
export type DocType = (typeof DOC_TYPES)[number];

/** O prazo de guarda: os anos, ou "permanent". */
export type Retention = number | 'permanent';
export type Policy = Record<DocType, Retention>;

/** O maior prazo em anos aceito (acima disso, use "permanent"). */
export const MAX_YEARS = 100;

/** A instituição: atende menores (pede a data de nascimento) e é regulada pelo MEC (diploma e histórico). */
export interface Institution {
  readonly servesMinors: boolean;
  readonly regulated: boolean;
}

export interface GuardianInput {
  readonly name?: unknown;
  readonly cpf?: unknown;
  readonly consent?: unknown;
}

export interface RegistrationInput {
  readonly birthdate?: unknown;
  readonly guardian?: GuardianInput | null;
}

export type Status = 'active' | 'pending_guardian';

export interface Registration {
  readonly problem: string | null;
  readonly minor: boolean;
  readonly status: Status;
}

// ---------------------------------------------------------------------------------------------------- as datas (UTC)

const DATE = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?$/;
const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

/** As partes de uma data válida (o dia existe no mês), ou null. */
function parts(value: unknown): [number, number, number, number, number, number] | null {
  if (typeof value !== 'string') return null;
  const m = DATE.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? '0', m[5] ?? '0', m[6] ?? '0'].map(Number) as [number, number, number, number, number, number];
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) return null;
  return [y, mo, d, h, mi, s];
}

const format = (t: Date): string =>
  `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`;

function shift(value: string, years: number, days: number): string {
  const p = parts(value);
  if (!p) throw new Error(`data inválida: ${value}`);
  // Como o modify() do PHP: 29/02 + 1 ano vira 01/03.
  return format(new Date(Date.UTC(p[0] + years, p[1] - 1, p[2] + days, p[3], p[4], p[5])));
}

/** Compara duas datas no formato do banco (a ordem do texto é a ordem do tempo). */
const before = (a: string, b: string): boolean => (a.length === 10 ? `${a} 00:00:00` : a) < (b.length === 10 ? `${b} 00:00:00` : b);

/** A idade completa em anos na data de hoje, ou null se a data de nascimento não é válida. */
export function age(birthdate: unknown, today: string): number | null {
  const b = parts(birthdate);
  const t = parts(today);
  if (!b || !t) return null;
  let years = t[0] - b[0];
  if (t[1] < b[1] || (t[1] === b[1] && t[2] < b[2])) years--;
  return years;
}

// ------------------------------------------------------------------------------------------------------------ o CPF

/** O CPF com os dígitos verificadores certos (com ou sem a pontuação; os 11 dígitos iguais não valem). */
export function cpfValid(cpf: unknown): boolean {
  if (typeof cpf !== 'string' || !/^(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11})$/.test(cpf.trim())) return false;
  const d = cpf.replace(/\D/g, '').split('').map(Number);
  if (d.every((n) => n === d[0])) return false;
  for (const len of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += (d[i] as number) * (len + 1 - i);
    const check = ((sum * 10) % 11) % 10;
    if (check !== d[len]) return false;
  }
  return true;
}

/** O CPF mascarado para o admin: só os 6 dígitos do meio aparecem ("***.456.789-**"). */
export function maskCpf(cpf: string): string {
  const d = cpf.replace(/\D/g, '');
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

// -------------------------------------------------------------------------------------------- o cadastro e o responsável

const nameOk = (v: unknown): boolean => typeof v === 'string' && [...v.trim()].length >= 2 && [...v.trim()].length <= 80 && !/[\u0000-\u001F\u007F<>]/u.test(v);

/** O problema dos dados do responsável, ou null. A ordem: o nome, o CPF e o aceite. */
export function guardianProblem(g: GuardianInput): string | null {
  if (!nameOk(g.name)) return 'GUARDIAN_NAME_INVALID';
  if (!cpfValid(g.cpf)) return 'CPF_INVALID';
  if (g.consent !== true) return 'CONSENT_REQUIRED';
  return null;
}

/**
 * O cadastro na instituição. Sem a chave "atende menores", nada a mais é pedido nem aceito (os dados mínimos). Com ela,
 * a data de nascimento é obrigatória; abaixo de 18 anos, sem o responsável, a conta nasce pendente.
 */
export function registration(inst: Institution, input: RegistrationInput, today: string): Registration {
  const given = input.birthdate !== undefined && input.birthdate !== null && input.birthdate !== '';
  const guardian = input.guardian ?? null;
  const fail = (problem: string, minor = false): Registration => ({ problem, minor, status: 'active' });
  if (!inst.servesMinors) {
    if (given) return fail('BIRTHDATE_NOT_ALLOWED');
    if (guardian !== null) return fail('GUARDIAN_NOT_ALLOWED');
    return { problem: null, minor: false, status: 'active' };
  }
  if (!given) return fail('BIRTHDATE_REQUIRED');
  const years = age(input.birthdate, today);
  if (years === null || years < 0 || years > 120 || before(today, input.birthdate as string)) return fail('BIRTHDATE_INVALID');
  const minor = years < ADULT_AGE;
  if (!minor) return guardian !== null ? fail('GUARDIAN_NOT_ALLOWED') : { problem: null, minor, status: 'active' };
  if (guardian === null) return { problem: null, minor, status: 'pending_guardian' };
  const problem = guardianProblem(guardian);
  return problem === null ? { problem: null, minor, status: 'active' } : fail(problem, minor);
}

/** Só a conta ativa se matricula: a do menor sem o aceite do responsável espera. */
export const canEnroll = (status: string): boolean => status === 'active';

/** Os termos aceitos estão velhos: o próximo login pede o aceite da versão nova. */
export const termsOutdated = (accepted: string): boolean => accepted < TERMS_VERSION;

// --------------------------------------------------------------------------------------------------------- a exclusão

export interface Deletion {
  readonly state: 'pending' | 'cancelled' | 'running' | 'done';
  readonly scheduledFor: string;
}

export interface Account {
  readonly status: 'active' | 'deleted';
  readonly deletion: Deletion | null;
}

/** O problema do pedido de exclusão, ou null. A ordem: a conta já apagada, a senha e o pedido em andamento. */
export function deletionRequestProblem(account: Account, passwordOk: boolean): string | null {
  if (account.status === 'deleted') return 'ACCOUNT_DELETED';
  if (!passwordOk) return 'PASSWORD_INVALID';
  const s = account.deletion?.state;
  if (s === 'pending' || s === 'running') return 'ALREADY_REQUESTED';
  return null;
}

/** Quando a exclusão vira definitiva: o pedido mais a carência. */
export const scheduledFor = (requestedAt: string): string => shift(requestedAt, 0, GRACE_DAYS);

/** Entrar de novo cancela a exclusão só dentro da carência. */
export const canCancel = (d: Deletion, now: string): boolean => d.state === 'pending' && before(now, d.scheduledFor);

/** O Cron apaga a conta cuja carência acabou. */
export const isDue = (d: Deletion, now: string): boolean => d.state === 'pending' && !before(now, d.scheduledFor);

/** O que o login faz com a conta: entra, entra e cancela a exclusão, ou é recusado. */
export function loginOutcome(account: Account, now: string): 'ok' | 'cancel_deletion' | 'ACCOUNT_DELETED' | 'ACCOUNT_DELETING' {
  if (account.status === 'deleted') return 'ACCOUNT_DELETED';
  const d = account.deletion;
  if (d === null || d.state === 'cancelled' || d.state === 'done') return 'ok';
  if (canCancel(d, now)) return 'cancel_deletion';
  return 'ACCOUNT_DELETING';
}

/** O alfabeto do código do "Anônimo #XXXXX" (o mesmo do código do certificado: sem I, L, O e U). */
export const ANON_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const anonLabel = (code: string): string => `Anônimo #${code}`;

export const anonCodeValid = (code: unknown): boolean => typeof code === 'string' && new RegExp(`^[${ANON_ALPHABET}]{5}$`).test(code);

// ------------------------------------------------------------------------------------------------------- a guarda legal

/** O prazo mínimo da lei para o tipo: o diploma e o histórico do MEC (Portaria 315/2018), o fiscal (CTN, art. 173). */
export function legalMinimum(type: DocType, regulated: boolean): Retention {
  if (type === 'academic_record') return regulated ? 'permanent' : 0;
  if (type === 'fiscal') return 5;
  return 0;
}

/** O padrão de cada tipo, quando a instituição não escolheu. */
export function defaultPolicy(regulated: boolean): Policy {
  return { academic_record: regulated ? 'permanent' : 5, free_course_certificate: 5, fiscal: 5 };
}

const years = (r: Retention): number => (r === 'permanent' ? Infinity : r);

/** O problema da política da instituição, ou null. Só o master muda; nenhum prazo abaixo do mínimo da lei. */
export function policyProblem(role: string, regulated: boolean, policy: Record<string, unknown>): string | null {
  if (role !== 'tenant_admin') return 'FORBIDDEN';
  for (const [type, value] of Object.entries(policy)) {
    if (!(DOC_TYPES as readonly string[]).includes(type)) return 'TYPE_UNKNOWN';
    if (value !== 'permanent' && !(Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_YEARS)) return 'RETENTION_INVALID';
    if (years(value as Retention) < years(legalMinimum(type as DocType, regulated))) return 'RETENTION_BELOW_LEGAL_MINIMUM';
  }
  return null;
}

/**
 * Até quando o documento fica com o nome. O prazo conta da data do documento; o fiscal, do 1º dia do ano seguinte
 * (CTN, art. 173, I).
 */
export function holdUntil(type: DocType, issuedAt: string, retention: Retention): string | 'permanent' {
  if (retention === 'permanent') return 'permanent';
  if (type === 'fiscal') {
    const y = Number(issuedAt.slice(0, 4));
    return `${pad(y + 1 + retention, 4)}-01-01 00:00:00`;
  }
  return shift(issuedAt.length === 10 ? `${issuedAt} 00:00:00` : issuedAt, retention, 0);
}

/** O que a exclusão (ou o Cron da guarda) faz com o documento agora: anonimiza, ou guarda até a data. */
export function documentAction(type: DocType, issuedAt: string, retention: Retention, now: string): { action: 'anonymize' } | { action: 'hold'; until: string | 'permanent' } {
  const until = holdUntil(type, issuedAt, retention);
  if (until !== 'permanent' && !before(now, until)) return { action: 'anonymize' };
  return { action: 'hold', until };
}
