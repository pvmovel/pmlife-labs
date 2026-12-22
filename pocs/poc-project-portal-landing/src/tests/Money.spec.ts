import { describe, expect, it } from 'vitest';
import cases from '../../conformance/plan-cost-cases.json';
import { addCents, applyBps, isBps, isCents, MAX_CENTS } from '../Domain/Money';

describe('Money: centavos inteiros e pontos-base', () => {
  it.each(cases.applyBps)('Gherkin: aplicar $bps bps a $cents centavos dá $expected ($why)', ({ cents, bps, expected }) => {
    expect(applyBps(cents, bps)).toBe(expected);
  });

  it('o meio centavo vai sempre para o par (o arredondamento do banqueiro)', () => {
    // 0,5 ➔ 0, 1,5 ➔ 2, 2,5 ➔ 2, 3,5 ➔ 4: somando muitas cobranças, o erro não puxa sempre para o mesmo lado.
    expect([1, 3, 5, 7].map((c) => applyBps(c, 5000))).toEqual([0, 2, 2, 4]);
  });

  it('recusa o que não é centavo nem bps: fração, negativo, acima do teto e não número', () => {
    expect(isCents(10.5)).toBe(false);
    expect(isCents(-1)).toBe(false);
    expect(isCents(MAX_CENTS + 1)).toBe(false);
    expect(isCents('100')).toBe(false);
    expect(isBps(10_001)).toBe(false);
    expect(isBps(12.5)).toBe(false);
    expect(() => applyBps(1.5, 100)).toThrow(RangeError);
    expect(() => applyBps(100, -1)).toThrow(RangeError);
  });

  it('a soma confere o resultado', () => {
    expect(addCents(29_900, 50_000)).toBe(79_900);
    expect(() => addCents(-5, 1)).toThrow(RangeError);
  });
});
