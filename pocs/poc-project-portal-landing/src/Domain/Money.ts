// Dinheiro em centavos inteiros e percentual em pontos-base (bps: 1% = 100 bps). Nunca ponto flutuante: R$ 0,10 + R$ 0,20
// em float dá 0,30000000000000004, e um centavo a mais numa fatura é um chamado no suporte.

/** O maior valor aceito em centavos: R$ 10 milhões. Com 10.000 bps, o produto (1e13) fica longe do limite do `Number` (2^53). */
export const MAX_CENTS = 1_000_000_000;

/** 100% em pontos-base. */
export const FULL_BPS = 10_000;

/** Um valor em centavos é válido se for inteiro, não negativo e até {@link MAX_CENTS}. */
export function isCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS;
}

/** Pontos-base válidos: inteiro de 0 a 10.000. */
export function isBps(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= FULL_BPS;
}

/** Uma faixa fechada `[min, max]`; o valor único é a faixa com `min === max`. */
export interface Range {
  readonly min: number;
  readonly max: number;
}

/**
 * Aplica um percentual em bps a um valor em centavos, com o arredondamento meio-par (o "do banqueiro"): o meio centavo
 * vai para o par mais próximo, para que somas de muitas cobranças não puxem sempre para cima.
 */
export function applyBps(cents: number, bps: number): number {
  if (!isCents(cents) || !isBps(bps)) throw new RangeError(`applyBps fora do domínio: ${cents} × ${bps}`);
  const product = cents * bps;
  const quotient = Math.floor(product / FULL_BPS);
  const twiceRemainder = (product - quotient * FULL_BPS) * 2;
  if (twiceRemainder > FULL_BPS) return quotient + 1;
  if (twiceRemainder < FULL_BPS) return quotient;
  return quotient % 2 === 0 ? quotient : quotient + 1;
}

/** Soma em centavos, conferindo que o resultado continua um valor válido. */
export function addCents(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum) || sum < 0) throw new RangeError(`soma fora do domínio: ${a} + ${b}`);
  return sum;
}
