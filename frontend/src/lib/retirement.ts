export const LIFE_END = 100;

/**
 * Pot balance in today's money, year by year from retirement, for a withdrawal of `rate`% of the
 * starting pot that rises with inflation each year (the 4% rule as Bengen defined it).
 */
export function simulate(pot: number, rate: number, realGrowth: number, retireAge: number) {
  const draw = pot * rate / 100;
  const out: { age: number; balance: number }[] = [{ age: retireAge, balance: pot }];
  let bal = pot;
  let depletedAge: number | null = null;
  for (let age = retireAge + 1; age <= LIFE_END; age++) {
    bal = bal * (1 + realGrowth) - draw;
    if (bal <= 0 && depletedAge === null) depletedAge = age;
    out.push({ age, balance: Math.max(0, bal) });
  }
  return { points: out, depletedAge };
}

/** Savings you could draw an income from in a forecast row: net worth minus the home, in today's money. */
export function spendablePot(row: any): number {
  return row ? Math.max(0, (row.total - (row.by_tax?.property ?? 0)) / (row.deflator || 1)) : 0;
}
