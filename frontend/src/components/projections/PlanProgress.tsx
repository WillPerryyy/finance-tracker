import { useEffect, useMemo, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { getExchangeRates, getProgress } from '../../api/client';
import { Panel } from '../ui';
import { money, longDate } from '../../lib/format';
import { netWorthTimeline } from '../../lib/netWorth';

const ts = (d: string) => new Date(d + 'T00:00:00').getTime();

/** What an earlier forecast said you'd have today, against what you have. */
export default function PlanProgress({ accounts, debts, version, withOthers }: { accounts: any[]; debts: any[]; version: unknown; withOthers: boolean }) {
  const [data, setData] = useState<any>(null);
  const [rates, setRates] = useState<Record<string, number> | undefined>();
  const [baseline, setBaseline] = useState<string | undefined>();

  useEffect(() => {
    let live = true;
    getProgress(baseline).then(d => { if (live) setData(d); }).catch(() => { if (live) setData(null); });
    return () => { live = false; };
  }, [baseline, version]);
  useEffect(() => { getExchangeRates().then(r => setRates(r?.rates)).catch(() => {}); }, []);

  const cmp = data?.comparison;
  const chart = useMemo(() => {
    if (!cmp) return [];
    const points = new Map<number, { t: number; planned?: number; actual?: number }>();
    const put = (date: string, patch: object) => points.set(ts(date), { ...(points.get(ts(date)) ?? { t: ts(date) }), ...patch });
    cmp.line.forEach((p: any) => put(p.date, { planned: p.planned }));
    put(cmp.date, { actual: cmp.start_total });
    netWorthTimeline(accounts, debts, data.currency, rates).filter(p => p.date > cmp.date && p.date < cmp.today).forEach(p => put(p.date, { actual: p.total }));
    put(cmp.today, { actual: cmp.actual });
    return [...points.values()].sort((a, b) => a.t - b.t);
  }, [cmp, accounts, debts, rates, data?.currency]);

  if (!data) return null;
  const cur = data.currency;

  if (!cmp) {
    const saved = data.first_saved ? new Date(data.first_saved + 'T00:00:00') : new Date();
    const ready = new Date(saved.getFullYear(), saved.getMonth() + 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    return (
      <Panel title="Are you on plan?" sub="Compares an earlier forecast with what actually happened.">
        <p className="muted text-[14px]">The app now keeps a copy of your forecast each month. Your first comparison will be here in {ready}, and gets more useful as the months build up.</p>
      </Panel>
    );
  }

  const ahead = cmp.difference >= 0;
  const level = Math.abs(cmp.difference) < Math.max(1, Math.abs(cmp.planned) * 0.005);
  const tone = level ? 'var(--color-text)' : ahead ? 'var(--color-positive)' : 'var(--color-negative)';

  return (
    <Panel
      title="Are you on plan?"
      sub={`Your forecast from ${longDate(cmp.date)} against your balances today, in actual dollars (not adjusted for inflation).${withOthers ? ' This profile only.' : ''}`}
      actions={data.baselines.length > 1 ? (
        <label className="flex items-center gap-2 text-[13px] muted">Compare with
          <select className="form-input" style={{ width: 'auto' }} value={cmp.id} onChange={e => setBaseline(e.target.value)}>
            {[...data.baselines].reverse().map((b: any) => <option key={b.id} value={b.id}>{longDate(b.date)}</option>)}
          </select>
        </label>
      ) : undefined}
    >
      <p className="text-[15px]">
        {level ? <>You’re <strong>on plan</strong>.</> : <>You’re <strong style={{ color: tone }}>{money(Math.abs(cmp.difference), cur)} {ahead ? 'ahead of' : 'behind'}</strong> plan.</>}{' '}
        <span className="muted">You have {money(cmp.actual, cur)}. The forecast expected {money(cmp.planned, cur)} by now.</span>
      </p>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mt-4 items-start">
        <div>
          <div style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{ top: 8, right: 12, bottom: 0, left: 4 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickLine={false} minTickGap={48}
                  tickFormatter={t => new Date(t).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })} />
                <YAxis tickFormatter={v => money(v as number, cur, { compact: true })} width={64} tickLine={false} axisLine={false} domain={['auto', 'auto']} />
                <Tooltip labelFormatter={(t: any) => new Date(Number(t)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  formatter={(v: any, n: any) => [money(Number(v), cur), n]} contentStyle={{ borderRadius: 8, fontSize: 13 }} />
                <Line dataKey="planned" name="Forecast" stroke="var(--color-text-3)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />
                <Line dataKey="actual" name="Actual" type="stepAfter" stroke="var(--color-accent)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <ul className="flex gap-6 mt-2 text-[13px] muted">
            <li className="flex items-center gap-2"><span className="inline-block w-3 border-t-2 border-dashed" style={{ borderColor: 'var(--color-text-3)' }} /> Forecast</li>
            <li className="flex items-center gap-2"><span className="inline-block w-3 h-[2px]" style={{ background: 'var(--color-accent)' }} /> Actual</li>
          </ul>
        </div>
        {cmp.accounts.length > 0 && (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th>Account</th><th className="num">Forecast</th><th className="num">Actual</th><th className="num">Difference</th></tr></thead>
              <tbody>
                {cmp.accounts.map((a: any) => (
                  <tr key={a.key}>
                    <td>{a.name}{a.planned === null ? <span className="faint text-[12px]"> added since</span> : a.actual === null ? <span className="faint text-[12px]"> removed since</span> : null}</td>
                    <td className="num">{a.planned === null ? '–' : money(a.planned, cur)}</td>
                    <td className="num">{a.actual === null ? '–' : money(a.actual, cur)}</td>
                    <td className={`num ${Math.abs(a.difference) < 1 ? 'faint' : a.difference > 0 ? 'text-positive' : 'text-negative'}`}>
                      {Math.abs(a.difference) < 1 ? '–' : `${a.difference > 0 ? '+' : '−'}${money(Math.abs(a.difference), cur)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="form-hint mt-3">Uses the last balance you recorded for each account, so update them first for a fair comparison.</p>
    </Panel>
  );
}
