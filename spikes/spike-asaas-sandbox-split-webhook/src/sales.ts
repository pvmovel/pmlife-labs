// As regras da venda avulsa (US89), iguais às de php/Sales/SalesRules.php: os dois lados rodam os casos de cases/.
// O dinheiro é sempre em centavos inteiros: nunca um número com vírgula no meio da conta.

/** A oferta: o que se vende, por quanto e por quanto tempo de acesso. */
export interface Offer {
  /** O item vendido (a disciplina, e depois o programa e o pacote). */
  item: string;
  /** O preço cheio, em centavos. */
  fullCents: number;
  /** O preço atual, em centavos (igual ao cheio, ou em promoção). */
  currentCents: number;
  /** O piso, em centavos: nenhuma promoção desce abaixo dele. */
  floorCents: number;
  /** Os dias de acesso depois do pagamento, ou null para o acesso vitalício. */
  accessDays: number | null;
}

/** O aluno que vai estudar, e o responsável se ele for menor. */
export interface BuyerInput {
  /** O nome do aluno. */
  name: unknown;
  /** O CPF do aluno (dispensado se ele for menor). */
  cpf?: unknown;
  /** Se o aluno tem menos de 18 anos (a regra da idade é a da US100). */
  minor: boolean;
  /** O responsável, obrigatório para o menor. */
  guardian?: { name: unknown; cpf: unknown } | null;
}

/** Quem paga: o nome e o CPF que vão para o gateway. */
export interface Buyer {
  /** O nome de quem paga. */
  name: string;
  /** Os 11 dígitos do CPF de quem paga. */
  cpf: string;
  /** Quem paga: o próprio aluno ou o responsável. */
  payer: 'student' | 'guardian';
}

/** A divisão estimada do valor bruto. */
export interface Split {
  /** A parte do PMLife, em centavos (arredondada para baixo). */
  pmlifeCents: number;
  /** O resto, da instituição, em centavos. */
  institutionCents: number;
}

/** O estado da compra. Só o "paid" dá acesso. */
export type State = 'pending' | 'overdue' | 'paid' | 'refunding' | 'refunded' | 'chargeback' | 'cancelled';

/** O resultado de um evento do webhook sobre a compra. */
export interface Transition {
  /** O estado depois do evento (igual ao de antes, se ele não muda nada). */
  state: State;
  /** Se o estado mudou. */
  changed: boolean;
  /** Se a compra dá acesso no estado novo. */
  access: boolean;
  /** Se o certificado emitido deve ser revogado (o chargeback abre a revogação da US98). */
  revoke: boolean;
}

export const MAX_CENTS = 10_000_000; // R$ 100.000,00: acima disso é engano de digitação
export const MAX_REVSHARE_BP = 5_000; // a parte do PMLife: até 50% (em pontos-base, 1 bp = 0,01%)
export const MAX_ACCESS_DAYS = 3_650;

const centsOk = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= MAX_CENTS;

/** O problema da oferta, ou null. A ordem: o item, os preços (inteiros), o piso, o atual e o acesso. */
export function offerProblem(o: Partial<Offer>): string | null {
  if (typeof o.item !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(o.item)) return 'OFFER_ITEM_INVALID';
  if (!centsOk(o.fullCents) || !centsOk(o.currentCents) || !centsOk(o.floorCents)) return 'OFFER_PRICE_INVALID';
  if (o.floorCents > o.fullCents) return 'OFFER_FLOOR_ABOVE_FULL';
  if (o.currentCents < o.floorCents) return 'OFFER_BELOW_FLOOR';
  if (o.currentCents > o.fullCents) return 'OFFER_ABOVE_FULL';
  if (o.accessDays !== null && !(Number.isInteger(o.accessDays) && (o.accessDays as number) >= 1 && (o.accessDays as number) <= MAX_ACCESS_DAYS)) return 'OFFER_ACCESS_INVALID';
  return null;
}

/** O desconto da oferta em relação ao cheio, em pontos percentuais inteiros (arredondado para baixo). */
export function discountPercent(o: Offer): number {
  return Math.floor(((o.fullCents - o.currentCents) * 100) / o.fullCents);
}

/** O valor em reais para a API do gateway (2 casas), a partir dos centavos. */
export function apiValue(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/** Os centavos a partir do valor da API (número ou texto com até 2 casas), ou null se não for um valor. */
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

/**
 * A divisão estimada do valor. O gateway aplica o percentual sobre o valor líquido (depois da tarifa), então a parte
 * real é um pouco menor; a estimativa usa o valor dado e arredonda a parte do PMLife para baixo (o centavo que sobra
 * fica com a instituição).
 */
export function split(cents: number, bp: number): Split {
  const pmlifeCents = Math.floor((cents * bp) / 10_000);
  return { pmlifeCents, institutionCents: cents - pmlifeCents };
}

// ------------------------------------------------------------------------------------------------------------ o comprador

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

/** O CPF mascarado: o que a plataforma guarda e mostra ("***.982.247-**"). O CPF inteiro só vai para o gateway. */
export function maskCpf(cpf: string): string {
  const d = cpf.replace(/\D/g, '');
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

const nameOk = (v: unknown): v is string => typeof v === 'string' && [...v.trim()].length >= 2 && [...v.trim()].length <= 80 && ![...v].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 || ch === '<' || ch === '>');

/**
 * Quem paga: o aluno adulto paga com o próprio CPF; o menor não paga, e quem paga é o responsável (o nome e o CPF dele).
 * O CPF do menor nunca é pedido (o princípio da necessidade, LGPD, art. 6º, III).
 */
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

// ------------------------------------------------------------------------------------------------- o pagamento por evento

/** O estado que cada evento do gateway leva. O evento fora da lista não muda nada. */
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

/** O status que a API do gateway devolve na consulta, traduzido para o evento equivalente (a reconciliação). */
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

/** A ordem dos estados: o evento só leva para frente, então o que chega fora de ordem não volta a compra atrás. */
const RANK: Record<State, number> = { pending: 0, overdue: 1, paid: 2, refunding: 3, refunded: 4, chargeback: 4, cancelled: 4 };

/** O que o evento faz com a compra. Os estados finais (estornado, chargeback, cancelado) não mudam mais. */
export function transition(current: State, event: string): Transition {
  const target = EVENT_STATE[event];
  const keep = (): Transition => ({ state: current, changed: false, access: current === 'paid', revoke: false });
  if (target === undefined || RANK[current] === 4 || RANK[target] <= RANK[current]) return keep();
  return { state: target, changed: true, access: target === 'paid', revoke: target === 'chargeback' };
}

/** Até quando vai o acesso, contado do pagamento (UTC, "AAAA-MM-DD hh:mm:ss"), ou null se for vitalício. */
export function accessUntil(paidAt: string, accessDays: number | null): string | null {
  if (accessDays === null) return null;
  const d = new Date(`${paidAt.replace(' ', 'T')}Z`);
  d.setUTCDate(d.getUTCDate() + accessDays);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** Se a compra dá acesso agora. */
export function hasAccess(state: State, until: string | null, now: string): boolean {
  return state === 'paid' && (until === null || now < until);
}

// ------------------------------------------------------------------------------------------------------------ os limites

export const LIMIT_PER_SESSION = 3;
export const LIMIT_PER_DAY = 100;

/** O limite da demo contra abuso (a sessão e o dia inteiro), ou null se ainda cabe uma compra. */
export function limitProblem(inSession: number, today: number): string | null {
  if (inSession >= LIMIT_PER_SESSION) return 'SESSION_LIMIT';
  if (today >= LIMIT_PER_DAY) return 'DAILY_LIMIT';
  return null;
}
