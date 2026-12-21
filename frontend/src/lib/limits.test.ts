import { describe, expect, it } from 'vitest';
import { LIMITS, checkLimits, limitYear } from './accountTypes';

const acc = (account_type: string, yearly: number, extra = {}) =>
  ({ name: account_type, account_type, currency: 'USD', contribution_amount: yearly, contribution_frequency: 'annual', ...extra });
const check = (accounts: any[], age: number, year: number) => checkLimits(accounts, year - age, undefined, 0, 'USD', year);

describe('contribution limits', () => {
  it('uses this year, or the newest year it knows', () => {
    expect(limitYear(2026)).toBe(2026);
    expect(limitYear(2027)).toBe(2027);
    expect(limitYear(2040)).toBe(Math.max(...Object.keys(LIMITS).map(Number)));
    expect(limitYear(2020)).toBe(2026);
  });

  it.each([
    // type, age, year, limit
    ['401k', 40, 2026, 24_500], ['401k', 40, 2027, 25_500],
    ['401k', 50, 2027, 34_000], ['401k', 59, 2027, 34_000],
    ['401k', 60, 2027, 37_250], ['401k', 63, 2027, 37_250], ['401k', 64, 2027, 34_000],
    ['457b', 40, 2027, 25_500], ['457b', 61, 2027, 37_250], ['457b', 61, 2026, 35_750],
    ['roth_ira', 40, 2027, 7_500], ['roth_ira', 50, 2027, 8_600],
    ['hsa', 40, 2026, 4_400], ['hsa', 40, 2027, 4_500], ['hsa', 55, 2027, 5_500],
  ] as const)('%s at %i in %i is %i', (type, age, year, limit) => {
    expect(check([acc(type, limit)], age, year)).toEqual([]);
    expect(check([acc(type, limit + 1)], age, year)[0]).toMatchObject({ limit, year });
  });

  it('allows more for family HSA cover', () => {
    expect(check([acc('hsa', 9_000, { hsa_coverage: 'family' })], 40, 2027)).toEqual([]);
    expect(check([acc('hsa', 9_000, { hsa_coverage: 'family' })], 40, 2026)[0].limit).toBe(8_750);
  });

  it('adds IRAs together', () => {
    expect(check([acc('traditional_ira', 5_000), acc('roth_ira', 5_000)], 40, 2027)[0]).toMatchObject({ id: 'ira', total: 10_000 });
  });

  it('counts the employer in the combined total only', () => {
    const over = check([acc('401k', 25_000, { employer_match_mode: 'fixed', employer_match_amount: 51_000 })], 40, 2027);
    expect(over.map(o => [o.id, o.limit])).toEqual([['total_dc', 75_000]]);
  });

  it('mentions next year only when its limit is different', () => {
    expect(check([acc('401k', 30_000)], 40, 2026)[0].next).toEqual({ year: 2027, limit: 25_500 });
    expect(check([acc('roth_ira', 9_000)], 40, 2026)[0].next).toBeNull();
    expect(check([acc('401k', 30_000)], 40, 2027)[0].next).toBeNull();
  });
});
