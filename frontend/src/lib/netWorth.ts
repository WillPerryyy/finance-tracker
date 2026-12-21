import { convert } from './format';

/** Net worth on every date a balance was recorded, carrying each item's latest known value forward. */
export function netWorthTimeline(accounts: any[], debts: any[], currency: string, rates: Record<string, number> | undefined) {
  const items = [
    ...accounts.map(a => ({ cur: a.currency ?? 'USD', sign: 1, points: [...(a.value_history ?? []), ...(a.last_updated ? [{ date: a.last_updated, value: a.value ?? 0 }] : [])] })),
    ...debts.map(d => ({ cur: d.currency ?? 'USD', sign: -1, points: [...(d.balance_history ?? []), ...(d.last_updated ? [{ date: d.last_updated, value: d.balance ?? 0 }] : [])] })),
  ].map(i => ({ ...i, points: i.points.sort((a, b) => a.date.localeCompare(b.date)) }));
  const dates = [...new Set(items.flatMap(i => i.points.map(p => p.date)))].sort();
  return dates.map(date => {
    let total = 0;
    for (const i of items) {
      let latest: number | null = null;
      for (const p of i.points) { if (p.date <= date) latest = p.value; else break; }
      if (latest !== null) total += i.sign * convert(latest, i.cur, currency, rates);
    }
    return { date, total: Math.round(total) };
  });
}
