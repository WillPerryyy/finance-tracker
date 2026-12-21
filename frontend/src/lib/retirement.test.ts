import { describe, expect, it } from 'vitest';
import { simulate, spendablePot } from './retirement';
import { netWorthTimeline } from './netWorth';

describe('retirement income', () => {
  it('runs out when the withdrawals add up to the pot', () => {
    expect(simulate(1000, 10, 0, 65).depletedAge).toBe(75);
  });
  it('never runs out when growth covers the withdrawal', () => {
    expect(simulate(1000, 4, 0.04, 65).depletedAge).toBeNull();
  });
  it('leaves the home out of the pot and uses today’s money', () => {
    expect(spendablePot({ total: 1200, by_tax: { property: 200 }, deflator: 2 })).toBe(500);
    expect(spendablePot(null)).toBe(0);
  });
});

describe('net worth timeline', () => {
  it('carries the last known balance forward and subtracts debts', () => {
    const t = netWorthTimeline(
      [{ value: 300, last_updated: '2026-03-01', value_history: [{ date: '2026-01-01', value: 100 }] }],
      [{ balance: 50, last_updated: '2026-02-01' }], 'USD', undefined);
    expect(t).toEqual([{ date: '2026-01-01', total: 100 }, { date: '2026-02-01', total: 50 }, { date: '2026-03-01', total: 250 }]);
  });
});
