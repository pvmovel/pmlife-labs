// As regras dos pacotes, das formações e das assinaturas (US101), iguais às de php/Subs/SubsRules.php: os dois lados
// rodam os casos de cases/. O dinheiro é sempre em centavos inteiros, e as datas são texto "AAAA-MM-DD" (UTC).
// O preço, o piso, o split e o comprador repetem as regras da venda avulsa (US89, spike-asaas-sandbox-split-webhook).

/** A periodicidade do plano. O vitalício é um pagamento único; os outros são uma assinatura do gateway. */
export type Period = 'monthly' | 'quarterly' | 'semiannual' | 'yearly' | 'biennial' | 'triennial' | 'lifetime';

/** O que a periodicidade vira no gateway. */
export interface PeriodInfo {
  /** O ciclo da assinatura no Asaas, ou null para o pagamento único (vitalício). */
  cycle: 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUALLY' | 'YEARLY' | null;
  /** Os meses que cada cobrança paga cobre, ou null para o vitalício. */
  months: number | null;
  /** O número de cobranças (os planos de 2 e 3 anos param sozinhos), ou null para a assinatura até o cancelamento. */
  maxPayments: number | null;
}

/** Os planos de 2 e 3 anos são a cobrança anual com fim (decisão do Pablo, 2026-12-31). */
export const PERIODS: Record<Period, PeriodInfo> = {
  monthly: { cycle: 'MONTHLY', months: 1, maxPayments: null },
  quarterly: { cycle: 'QUARTERLY', months: 3, maxPayments: null },
  semiannual: { cycle: 'SEMIANNUALLY', months: 6, maxPayments: null },
  yearly: { cycle: 'YEARLY', months: 12, maxPayments: null },
  biennial: { cycle: 'YEARLY', months: 12, maxPayments: 2 },
  triennial: { cycle: 'YEARLY', months: 12, maxPayments: 3 },
  lifetime: { cycle: null, months: null, maxPayments: 1 },
};

/** Um plano da oferta: a periodicidade e o valor de cada cobrança (um preço por periodicidade, decisão do Pablo). */
export interface Plan {
  /** A periodicidade. */
  period: Period;
  /** O preço cheio de cada cobrança, em centavos. */
  fullCents: number;
  /** O preço atual de cada cobrança, em centavos (igual ao cheio, ou em promoção). */
  currentCents: number;
  /** O piso, em centavos: nenhuma promoção desce abaixo dele. */
  floorCents: number;
}

/** O que se vende: uma disciplina, um pacote de disciplinas ou o programa completo. */
export type Kind = 'course' | 'package' | 'program';

/** A oferta, com um ou mais planos. */
export interface Offer {
  /** O id da oferta. */
  id: string;
  /** A modalidade. */
  kind: Kind;
  /** O programa (só na modalidade "program"). */
  program?: string | null;
  /** As disciplinas que o acesso libera (a do curso, as do pacote ou as do programa). */
  items: string[];
  /** Os planos, no máximo um por periodicidade. */
  plans: Plan[];
}

/** A cobrança de um contrato, como o webhook e a consulta deixam. */
export interface Charge {
  /** O vencimento ("AAAA-MM-DD"): o período pago começa nele. */
  due: string;
  /** O estado da cobrança (o mesmo da venda avulsa). */
  state: State;
}

/** O estado da cobrança. Só o "paid" conta para o acesso. */
export type State = 'pending' | 'overdue' | 'paid' | 'refunding' | 'refunded' | 'chargeback' | 'cancelled';

/** O resultado de um evento do webhook sobre a cobrança. */
export interface Transition {
  /** O estado depois do evento. */
  state: State;
  /** Se o estado mudou. */
  changed: boolean;
  /** Se a cobrança conta para o acesso no estado novo. */
  paid: boolean;
  /** Se o certificado emitido deve ser revogado (o chargeback abre a revogação da US98). */
  revoke: boolean;
}

/** O contrato do aluno: a assinatura (ou o vitalício) e as cobranças dele. */
export interface Contract {
  /** A periodicidade do plano. */
  period: Period;
  /** "active" até o cancelamento; "cancelled" depois (a assinatura não renova mais). */
  status: 'active' | 'cancelled';
  /** O chargeback: o contrato perde o acesso de vez. */
  revoked: boolean;
  /** As cobranças. */
  charges: Charge[];
}

/** A situação do acesso num dia. */
export type AccessState = 'pending' | 'active' | 'cancelling' | 'grace' | 'suspended' | 'ended' | 'refunded' | 'revoked' | 'cancelled';

export const MAX_CENTS = 10_000_000;
export const MAX_REVSHARE_BP = 5_000;
export const MAX_PLANS = 7;
export const MAX_ITEMS = 50;
/** A tolerância do atraso: 7 dias depois do fim do período pago (decisão do Pablo, 2026-12-31). */
export const GRACE_DAYS = 7;
export const LIMIT_PER_SESSION = 3;
export const LIMIT_PER_DAY = 100;

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const slugOk = (v: unknown): v is string => typeof v === 'string' && SLUG.test(v);
const centsOk = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= MAX_CENTS;

/** O problema do plano, ou null. A ordem: a periodicidade, os preços (inteiros), o piso e o atual. */
export function planProblem(p: Partial<Plan>): string | null {
  if (typeof p.period !== 'string' || !Object.hasOwn(PERIODS, p.period)) return 'PLAN_PERIOD_INVALID';
  if (!centsOk(p.fullCents) || !centsOk(p.currentCents) || !centsOk(p.floorCents)) return 'OFFER_PRICE_INVALID';
  if (p.floorCents > p.fullCents) return 'OFFER_FLOOR_ABOVE_FULL';
  if (p.currentCents < p.floorCents) return 'OFFER_BELOW_FLOOR';
  if (p.currentCents > p.fullCents) return 'OFFER_ABOVE_FULL';
  return null;
}

/**
 * O problema da oferta, ou null. A ordem: o id, a modalidade, o programa, as disciplinas (o curso tem 1; o pacote, 2 ou
 * mais; o programa, 1 ou mais; sem repetir), os planos (1 a 7, sem repetir a periodicidade) e cada plano.
 */
export function offerProblem(o: Partial<Offer>): string | null {
  if (!slugOk(o.id)) return 'OFFER_ID_INVALID';
  if (o.kind !== 'course' && o.kind !== 'package' && o.kind !== 'program') return 'OFFER_KIND_INVALID';
  const program = o.program ?? null;
  if (o.kind === 'program' && !slugOk(program)) return 'OFFER_PROGRAM_REQUIRED';
  if (o.kind !== 'program' && program !== null) return 'OFFER_PROGRAM_NOT_ALLOWED';
  const items = o.items;
  if (!Array.isArray(items) || items.length > MAX_ITEMS || !items.every(slugOk) || new Set(items).size !== items.length) return 'OFFER_ITEMS_INVALID';
  if (o.kind === 'course' && items.length !== 1) return 'OFFER_COURSE_ONE_ITEM';
  if (o.kind === 'package' && items.length < 2) return 'OFFER_PACKAGE_TWO_ITEMS';
  if (o.kind === 'program' && items.length < 1) return 'OFFER_ITEMS_INVALID';
  const plans = o.plans;
  if (!Array.isArray(plans) || plans.length < 1 || plans.length > MAX_PLANS) return 'OFFER_PLANS_INVALID';
  const periods = plans.map((p) => (p as Partial<Plan> | null)?.period);
  if (new Set(periods).size !== periods.length) return 'OFFER_PLAN_DUPLICATE';
  for (const p of plans) {
    const problem = planProblem((p ?? {}) as Partial<Plan>);
    if (problem !== null) return problem;
  }
  return null;
}

/**
 * A economia do plano frente ao mensal da mesma oferta, em pontos percentuais inteiros (arredondada para baixo), ou null
 * se não houver o mensal, se o plano for o próprio mensal ou o vitalício. O plano mais caro que o mensal dá 0.
 */
export function savingsPercent(plans: Plan[], period: Period): number | null {
  const monthly = plans.find((p) => p.period === 'monthly');
  const plan = plans.find((p) => p.period === period);
  const months = PERIODS[period]?.months ?? null;
  if (monthly === undefined || plan === undefined || months === null || months === 1) return null;
  const base = monthly.currentCents * months;
  return Math.max(0, Math.floor(((base - plan.currentCents) * 100) / base));
}

/** Se a oferta libera a disciplina. */
export function covers(o: Pick<Offer, 'items'>, item: string): boolean {
  return o.items.includes(item);
}

// ------------------------------------------------------------------------------------------------------------- as datas

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A data somada de meses, com o dia preso ao fim do mês (31/01 + 1 mês = 28/02 ou 29/02). */
export function addMonths(date: string, months: number): string {
  const m = DATE.exec(date);
  if (m === null) throw new Error(`data inválida: ${date}`);
  const total = Number(m[1]) * 12 + (Number(m[2]) - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(Number(m[3]), last);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** A data somada de dias. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ------------------------------------------------------------------------------------------------- a cobrança por evento

/** O estado que cada evento de cobrança leva (o mesmo da venda avulsa). O evento fora da lista não muda nada. */
export const EVENT_STATE: Record<string, State> = {
  PAYMENT_CREATED: 'pending',
  PAYMENT_UPDATED: 'pending',
  PAYMENT_OVERDUE: 'overdue',
  PAYMENT_CONFIRMED: 'paid',
  PAYMENT_RECEIVED: 'paid',
  PAYMENT_RECEIVED_IN_CASH: 'paid',
  PAYMENT_REFUND_IN_PROGRESS: 'refunding',
  PAYMENT_REFUNDED: 'refunded',
  PAYMENT_CHARGEBACK_REQUESTED: 'chargeback',
  PAYMENT_CHARGEBACK_DISPUTE: 'chargeback',
  PAYMENT_AWAITING_CHARGEBACK_REVERSAL: 'chargeback',
  PAYMENT_DELETED: 'cancelled',
};

/** Os eventos da assinatura que encerram a renovação (o cancelamento no gateway, por quem for). */
export const SUBSCRIPTION_END_EVENTS = ['SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED'];

/** O status da consulta da cobrança, traduzido para o evento equivalente (a reconciliação). */
export const STATUS_EVENT: Record<string, string> = {
  PENDING: 'PAYMENT_CREATED',
  OVERDUE: 'PAYMENT_OVERDUE',
  CONFIRMED: 'PAYMENT_CONFIRMED',
  RECEIVED: 'PAYMENT_RECEIVED',
  RECEIVED_IN_CASH: 'PAYMENT_RECEIVED_IN_CASH',
  REFUND_REQUESTED: 'PAYMENT_REFUND_IN_PROGRESS',
  REFUND_IN_PROGRESS: 'PAYMENT_REFUND_IN_PROGRESS',
  REFUNDED: 'PAYMENT_REFUNDED',
  CHARGEBACK_REQUESTED: 'PAYMENT_CHARGEBACK_REQUESTED',
  CHARGEBACK_DISPUTE: 'PAYMENT_CHARGEBACK_DISPUTE',
  AWAITING_CHARGEBACK_REVERSAL: 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL',
};

const RANK: Record<State, number> = { pending: 0, overdue: 1, paid: 2, refunding: 3, refunded: 4, chargeback: 4, cancelled: 4 };

/** O que o evento faz com a cobrança: só para frente, e os estados finais não mudam mais. */
export function transition(current: State, event: string): Transition {
  const target = EVENT_STATE[event];
  if (target === undefined || RANK[current] === 4 || RANK[target] <= RANK[current]) return { state: current, changed: false, paid: current === 'paid', revoke: false };
  return { state: target, changed: true, paid: target === 'paid', revoke: target === 'chargeback' };
}

// --------------------------------------------------------------------------------------------------------------- o acesso

/**
 * O que as cobranças pagas cobrem. Cada cobrança paga cobre os meses do ciclo a partir do vencimento dela (o período
 * fica preso ao vencimento: pagar atrasado não ganha dias). O cálculo olha todas as cobranças de novo, então o evento
 * repetido ou fora de ordem não estende o acesso duas vezes. O estorno e o chargeback tiram a cobrança da conta.
 */
export function coverage(period: Period, charges: Charge[]): { paidUntil: string | null; cyclesPaid: number; lifetime: boolean } {
  const paid = charges.filter((c) => c.state === 'paid');
  const months = PERIODS[period].months;
  if (months === null) return { paidUntil: null, cyclesPaid: paid.length, lifetime: paid.length > 0 };
  let paidUntil: string | null = null;
  for (const c of paid) {
    const end = addMonths(c.due, months);
    if (paidUntil === null || end > paidUntil) paidUntil = end;
  }
  return { paidUntil, cyclesPaid: paid.length, lifetime: false };
}

/**
 * A situação do acesso no dia (o "hoje" é uma data "AAAA-MM-DD"):
 * - revoked: o chargeback; sem acesso, e o certificado é revogado;
 * - pending: nenhuma cobrança paga ainda; cancelled: cancelada antes de pagar;
 * - refunded: a única cobrança paga foi estornada;
 * - active: dentro do período pago; cancelling: cancelada, mas dentro do período pago (o acesso vai até o fim dele);
 * - grace: o período acabou e a renovação não foi paga, até 7 dias depois; suspended: passou da tolerância (paga
 *   depois, volta sozinha);
 * - ended: o período acabou e não há renovação (cancelada, ou os planos de 2 e 3 anos completos).
 * O fim do acesso nunca apaga o progresso nem os certificados (só o chargeback revoga o certificado).
 */
export function accessState(c: Contract, today: string): { state: AccessState; access: boolean } {
  if (c.revoked) return { state: 'revoked', access: false };
  const cov = coverage(c.period, c.charges);
  if (cov.lifetime) return { state: 'active', access: true };
  if (cov.cyclesPaid === 0) {
    if (c.charges.some((x) => x.state === 'refunded' || x.state === 'refunding')) return { state: 'refunded', access: false };
    return { state: c.status === 'cancelled' ? 'cancelled' : 'pending', access: false };
  }
  const until = cov.paidUntil as string;
  if (today < until) return { state: c.status === 'cancelled' ? 'cancelling' : 'active', access: true };
  const max = PERIODS[c.period].maxPayments;
  const renews = c.status === 'active' && (max === null || cov.cyclesPaid < max);
  if (!renews) return { state: 'ended', access: false };
  if (today < addDays(until, GRACE_DAYS)) return { state: 'grace', access: true };
  return { state: 'suspended', access: false };
}

/** O que fica quando o acesso acaba: o progresso sempre; o certificado, menos no chargeback (decisão 7 do ADR-043). */
export function afterAccess(state: AccessState): { keepProgress: boolean; keepCertificates: boolean } {
  return { keepProgress: true, keepCertificates: state !== 'revoked' };
}

/** Se o aluno pode cancelar: a assinatura ativa (o vitalício é um pagamento único, sem renovação para cancelar). */
export function cancelProblem(c: Pick<Contract, 'period' | 'status' | 'revoked'>): string | null {
  if (PERIODS[c.period].cycle === null) return 'NOT_CANCELLABLE';
  if (c.status === 'cancelled' || c.revoked) return 'ALREADY_CANCELLED';
  return null;
}

// --------------------------------------------------------------------------------------- o dinheiro e o split (da US89)

/** O valor em reais para a API do gateway (2 casas), a partir dos centavos. */
export function apiValue(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/** Os centavos a partir do valor da API (número ou texto com até 2 casas), ou null. */
export function centsFromApi(v: unknown): number | null {
  const s = typeof v === 'number' ? v.toFixed(2) : typeof v === 'string' ? v.trim() : '';
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(s);
  if (m === null) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
}

/** O valor para a tela: "R$ 1.234,50". */
export function formatBrl(cents: number): string {
  const reais = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `R$ ${reais},${String(cents % 100).padStart(2, '0')}`;
}

/** O problema da parte do PMLife (em pontos-base), ou null. */
export function revshareProblem(bp: unknown): string | null {
  return Number.isInteger(bp) && (bp as number) >= 1 && (bp as number) <= MAX_REVSHARE_BP ? null : 'REVSHARE_INVALID';
}

/** O percentual que vai no split do gateway ("10.00" para 1000 bp). */
export function splitPercent(bp: number): string {
  return `${Math.floor(bp / 100)}.${String(bp % 100).padStart(2, '0')}`;
}

/** A divisão estimada de cada cobrança (a parte do PMLife arredondada para baixo). */
export function split(cents: number, bp: number): { pmlifeCents: number; institutionCents: number } {
  const pmlifeCents = Math.floor((cents * bp) / 10_000);
  return { pmlifeCents, institutionCents: cents - pmlifeCents };
}

// ---------------------------------------------------------------------------------------------- o comprador (da US89)

/** O aluno que vai estudar, e o responsável se ele for menor. */
export interface BuyerInput {
  /** O nome do aluno. */
  name: unknown;
  /** O CPF do aluno (dispensado se ele for menor). */
  cpf?: unknown;
  /** Se o aluno tem menos de 18 anos. */
  minor: boolean;
  /** O responsável, obrigatório para o menor. */
  guardian?: { name: unknown; cpf: unknown } | null;
}

/** Quem paga. */
export interface Buyer {
  /** O nome de quem paga. */
  name: string;
  /** Os 11 dígitos do CPF de quem paga. */
  cpf: string;
  /** O próprio aluno ou o responsável. */
  payer: 'student' | 'guardian';
}

export function cpfValid(cpf: unknown): boolean {
  if (typeof cpf !== 'string' || !/^(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11})$/.test(cpf.trim())) return false;
  const d = cpf.replace(/\D/g, '').split('').map(Number);
  if (d.every((n) => n === d[0])) return false;
  for (const len of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += (d[i] as number) * (len + 1 - i);
    if (((sum * 10) % 11) % 10 !== d[len]) return false;
  }
  return true;
}

/** O CPF mascarado ("***.982.247-**"): o que a plataforma guarda e mostra. */
export function maskCpf(cpf: string): string {
  const d = cpf.replace(/\D/g, '');
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

const nameOk = (v: unknown): v is string => typeof v === 'string' && [...v.trim()].length >= 2 && [...v.trim()].length <= 80 && ![...v].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 || ch === '<' || ch === '>');

/** Quem paga a assinatura: o adulto com o CPF dele; pelo menor, o responsável (o CPF do menor nunca é pedido). */
export function buyer(input: BuyerInput): { problem: string | null; buyer: Buyer | null } {
  const fail = (problem: string) => ({ problem, buyer: null });
  if (!nameOk(input.name)) return fail('NAME_INVALID');
  if (input.minor) {
    if (input.cpf !== undefined && input.cpf !== null && input.cpf !== '') return fail('MINOR_CPF_NOT_ALLOWED');
    const g = input.guardian ?? null;
    if (g === null) return fail('GUARDIAN_REQUIRED');
    if (!nameOk(g.name)) return fail('GUARDIAN_NAME_INVALID');
    if (!cpfValid(g.cpf)) return fail('CPF_INVALID');
    return { problem: null, buyer: { name: (g.name as string).trim(), cpf: (g.cpf as string).replace(/\D/g, ''), payer: 'guardian' } };
  }
  if (input.guardian !== undefined && input.guardian !== null) return fail('GUARDIAN_NOT_ALLOWED');
  if (!cpfValid(input.cpf)) return fail('CPF_INVALID');
  return { problem: null, buyer: { name: (input.name as string).trim(), cpf: (input.cpf as string).replace(/\D/g, ''), payer: 'student' } };
}

/** O limite da demo contra abuso (a sessão e o dia), ou null se ainda cabe uma assinatura. */
export function limitProblem(inSession: number, today: number): string | null {
  if (inSession >= LIMIT_PER_SESSION) return 'SESSION_LIMIT';
  if (today >= LIMIT_PER_DAY) return 'DAILY_LIMIT';
  return null;
}
