// As regras dos planos B2B (US103), iguais às de php/Revshare/Rules.php: os dois lados rodam os casos de cases/.
// O dinheiro é sempre em centavos inteiros, os percentuais em pontos-base (1500 = 15%), e as datas são texto
// "AAAA-MM-DD" (UTC). Os planos e as faixas vêm do catalog.json, com valores de referência.
//
// Decisões do Pablo (2027-01-02):
// - a mensalidade é só a fatura de referência (sem cobrança nesta fase);
// - a faixa do revshare sai do faturamento confirmado do MÊS ANTERIOR e vale o mês inteiro;
// - aluno ativo no mês: progresso ou entrada no campus no mês civil, com matrícula ativa (a contagem é do MySQL);
// - a instituição de antes dos planos entra num contrato sob medida igual ao de hoje (10% e sem cota).

/** Uma faixa do revshare: vale para o faturamento do mês anterior até `upToCents` (inclusive), ou acima de tudo (null). */
export interface Tier {
  /** O teto da faixa, em centavos, ou null na última (sem teto). */
  upToCents: number | null;
  /** O revshare da faixa, em pontos-base. */
  bp: number;
}

/** Um plano com preço (o Free, o Growth e o Pro). */
export interface PricedPlan {
  /** A mensalidade de referência, em centavos. */
  monthlyFeeCents: number;
  /** A cota de alunos ativos no mês, ou null sem cota. */
  mauQuota: number | null;
  /** As faixas, em ordem crescente de teto, a última sem teto. */
  tiers: Tier[];
}

/** O plano sob consulta (o Corporativo): só vale com um contrato sob medida. */
export interface CustomPlan {
  /** Marca o plano que não tem preço de tabela. */
  custom: true;
}

/** O contrato sob medida do master da plataforma: vale sobre o plano dentro da vigência. */
export interface Contract {
  /** A mensalidade de referência, em centavos. */
  monthlyFeeCents: number;
  /** O revshare único do contrato, em pontos-base (sem faixas). */
  revshareBp: number;
  /** A cota de alunos ativos no mês, ou null sem cota. */
  mauQuota: number | null;
  /** O primeiro dia da vigência. */
  start: string;
  /** O último dia da vigência (inclusive), ou null sem fim. */
  end: string | null;
}

/** O catálogo (catalog.json). */
export interface Catalog {
  /** Os planos, pelo id. */
  plans: Record<string, PricedPlan | CustomPlan>;
  /** O contrato das instituições de antes dos planos. */
  legacyContract: Contract;
}

/** A instituição, para as regras: o plano e o contrato sob medida (se houver). */
export interface Institution {
  /** O id do plano no catálogo. */
  plan: string;
  /** O contrato sob medida, ou null. */
  contract: Contract | null;
}

/** As condições que valem num dia: o que a venda, a cota e a fatura usam. */
export interface Terms {
  /** De onde vieram: o contrato em vigor ou o plano. */
  source: 'contract' | 'plan';
  /** O id do plano da instituição. */
  plan: string;
  /** O revshare da venda, em pontos-base. */
  bp: number;
  /** O índice da faixa (a partir de 0), ou null no contrato. */
  tier: number | null;
  /** A mensalidade de referência, em centavos. */
  monthlyFeeCents: number;
  /** A cota de alunos ativos, ou null sem cota. */
  mauQuota: number | null;
}

/** O teto do revshare (30%) e da cota, para recusar o contrato digitado errado. */
export const MAX_BP = 3000;
export const MAX_QUOTA = 1_000_000;
export const MAX_FEE_CENTS = 100_000_000;
/** O limite da venda de teste no sandbox: por sessão e por dia (o servidor todo). */
export const SESSION_LIMIT = 3;
export const DAILY_LIMIT = 100;

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Se o texto é uma data "AAAA-MM-DD" que existe no calendário. */
export function isDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** O mês do dia ("AAAA-MM"). */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** O mês anterior ao do dia ("AAAA-MM"), com a virada do ano. */
export function previousMonth(date: string): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return m === 1 ? `${String(y - 1).padStart(4, '0')}-12` : `${date.slice(0, 4)}-${String(m - 1).padStart(2, '0')}`;
}

/** O intervalo do mês para o SQL: do dia 1 (inclusive) ao dia 1 do mês seguinte (exclusive). */
export function monthRange(month: string): { from: string; to: string } {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const next = m === 12 ? `${String(y + 1).padStart(4, '0')}-01` : `${month.slice(0, 4)}-${String(m + 1).padStart(2, '0')}`;
  return { from: `${month}-01`, to: `${next}-01` };
}

/** O problema do catálogo (as faixas crescentes, a última sem teto, os percentuais e as cotas), ou null. */
export function catalogProblem(catalog: Catalog): string | null {
  for (const [id, plan] of Object.entries(catalog.plans)) {
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(id)) return 'PLAN_ID_INVALID';
    if ('custom' in plan) continue;
    if (!isInt(plan.monthlyFeeCents, 0, MAX_FEE_CENTS)) return 'FEE_INVALID';
    if (plan.mauQuota !== null && !isInt(plan.mauQuota, 1, MAX_QUOTA)) return 'QUOTA_INVALID';
    if (!Array.isArray(plan.tiers) || plan.tiers.length === 0) return 'TIERS_EMPTY';
    let last = -1;
    for (let i = 0; i < plan.tiers.length; i++) {
      const t = plan.tiers[i];
      if (!isInt(t.bp, 0, MAX_BP)) return 'REVSHARE_INVALID';
      const isLast = i === plan.tiers.length - 1;
      if (isLast !== (t.upToCents === null)) return 'TIER_CEILING_INVALID';
      if (t.upToCents !== null) {
        if (!isInt(t.upToCents, 1, Number.MAX_SAFE_INTEGER) || t.upToCents <= last) return 'TIERS_NOT_ASCENDING';
        last = t.upToCents;
      }
    }
  }
  return contractProblem(catalog.legacyContract);
}

/** A faixa do faturamento do mês anterior: a primeira cujo teto o faturamento não passa. */
export function tierFor(tiers: Tier[], revenueCents: number): { index: number; bp: number } {
  const index = tiers.findIndex((t) => t.upToCents === null || revenueCents <= t.upToCents);
  return { index, bp: tiers[index].bp };
}

/** O problema do contrato sob medida digitado pelo master, ou null. */
export function contractProblem(c: Contract): string | null {
  if (!isInt(c.monthlyFeeCents, 0, MAX_FEE_CENTS)) return 'FEE_INVALID';
  if (!isInt(c.revshareBp, 0, MAX_BP)) return 'REVSHARE_INVALID';
  if (c.mauQuota !== null && !isInt(c.mauQuota, 1, MAX_QUOTA)) return 'QUOTA_INVALID';
  if (!isDate(c.start)) return 'START_INVALID';
  if (c.end !== null && !isDate(c.end)) return 'END_INVALID';
  if (c.end !== null && c.end < c.start) return 'END_BEFORE_START';
  return null;
}

/** Se o contrato vale no dia: do início ao fim, inclusive (sem fim, vale para sempre depois do início). */
export function contractInForce(c: Contract, today: string): boolean {
  return c.start <= today && (c.end === null || today <= c.end);
}

/**
 * As condições do dia: o contrato em vigor vale sobre o plano; sem ele, a faixa do plano pelo faturamento do mês
 * anterior. O Corporativo sem contrato em vigor não vende (CONTRACT_REQUIRED).
 */
export function terms(inst: Institution, today: string, previousRevenueCents: number, catalog: Catalog): { problem: string | null; terms: Terms | null } {
  const plan = catalog.plans[inst.plan];
  if (plan === undefined) return { problem: 'PLAN_UNKNOWN', terms: null };
  if (inst.contract !== null && contractInForce(inst.contract, today)) {
    const c = inst.contract;
    return { problem: null, terms: { source: 'contract', plan: inst.plan, bp: c.revshareBp, tier: null, monthlyFeeCents: c.monthlyFeeCents, mauQuota: c.mauQuota } };
  }
  if ('custom' in plan) return { problem: 'CONTRACT_REQUIRED', terms: null };
  const tier = tierFor(plan.tiers, previousRevenueCents);
  return { problem: null, terms: { source: 'plan', plan: inst.plan, bp: tier.bp, tier: tier.index, monthlyFeeCents: plan.monthlyFeeCents, mauQuota: plan.mauQuota } };
}

/**
 * A divisão de uma venda, em centavos inteiros: a parte do PMLife arredonda para baixo (a favor da instituição), com
 * o piso de R$ 0,01 quando há revshare; sem revshare, nada vai para o PMLife.
 */
export function split(cents: number, bp: number): { pmlifeCents: number; institutionCents: number } {
  const pmlife = bp === 0 || cents <= 0 ? 0 : Math.max(1, Math.floor((cents * bp) / 10_000));
  return { pmlifeCents: pmlife, institutionCents: cents - pmlife };
}

/** O valor mínimo de uma cobrança no Asaas (R$ 5,00) e o teto da venda de teste da demo (R$ 10.000,00). */
export const MIN_SALE_CENTS = 500;
export const MAX_SALE_CENTS = 1_000_000;

/** O problema do valor da venda de teste, ou null. */
export function saleProblem(cents: unknown): string | null {
  return isInt(cents, MIN_SALE_CENTS, MAX_SALE_CENTS) ? null : 'SALE_VALUE_INVALID';
}

/** O percentual do split no formato do Asaas (`percentualValue`), com duas casas: 1350 -> "13.50". */
export function splitPercent(bp: number): string {
  return `${Math.floor(bp / 100)}.${String(bp % 100).padStart(2, '0')}`;
}

/** O percentual para a tela, sem zeros à direita: 1500 -> "15%", 1350 -> "13,5%", 1234 -> "12,34%". */
export function formatPercent(bp: number): string {
  const whole = Math.floor(bp / 100);
  const frac = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return frac === '' ? `${whole}%` : `${whole},${frac}%`;
}

/** O valor em reais para a tela: 123456 -> "R$ 1.234,56". */
export function formatBrl(cents: number): string {
  const reais = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `R$ ${reais},${String(cents % 100).padStart(2, '0')}`;
}

/** O estado da cota de alunos ativos no mês. */
export interface QuotaState {
  /** none (sem cota), ok, alert (80% ou mais), grace (acima da cota, na folga de 10%) ou locked (matrícula nova travada). */
  state: 'none' | 'ok' | 'alert' | 'grace' | 'locked';
  /** O uso da cota em % (arredondado para baixo), ou null sem cota. */
  percent: number | null;
  /** O limite com a folga: a partir dele, a matrícula nova é recusada. Null sem cota. */
  limit: number | null;
}

/** O estado da cota: o alerta em 80%, a folga de 10% acima da cota e a trava no limite da folga. */
export function quotaState(mau: number, quota: number | null): QuotaState {
  if (quota === null) return { state: 'none', percent: null, limit: null };
  const limit = Math.floor((quota * 11) / 10);
  const percent = Math.floor((mau * 100) / quota);
  const state = mau >= limit ? 'locked' : mau > quota ? 'grace' : mau * 100 >= quota * 80 ? 'alert' : 'ok';
  return { state, percent, limit };
}

/**
 * Se a matrícula pode entrar. Quem já estuda (com matrícula ativa) nunca é barrado: a trava pega só as matrículas
 * novas, e só quando os ativos do mês chegaram ao limite da folga.
 */
export function enrollProblem(mau: number, quota: number | null, alreadyStudent: boolean): string | null {
  if (alreadyStudent) return null;
  return quotaState(mau, quota).state === 'locked' ? 'MAU_QUOTA_REACHED' : null;
}

/** A fatura de referência do mês: a mensalidade mais o revshare de cada venda confirmada (sem cobrança nesta fase). */
export function invoice(t: Terms, salesCents: number[]): { feeCents: number; revshareCents: number; totalCents: number; sales: number } {
  const revshare = salesCents.reduce((sum, c) => sum + split(c, t.bp).pmlifeCents, 0);
  return { feeCents: t.monthlyFeeCents, revshareCents: revshare, totalCents: t.monthlyFeeCents + revshare, sales: salesCents.length };
}

/** O limite da venda de teste no sandbox: 3 por sessão e 100 por dia no servidor. */
export function limitProblem(inSession: number, today: number): string | null {
  if (inSession >= SESSION_LIMIT) return 'SESSION_LIMIT';
  if (today >= DAILY_LIMIT) return 'DAILY_LIMIT';
  return null;
}
