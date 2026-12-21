import { useEffect, useMemo, useRef, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { getCombinedForecast, getSettings, updateSettings, type ForecastBody, type Overrides } from '../../api/client';
import { Panel, Switch } from '../ui';
import { money, currencySymbol } from '../../lib/format';
import { spendablePot } from '../../lib/retirement';

export interface Plan extends Overrides { name: string }
interface Pair { a: Plan; b: Plan }

const COLORS = { a: 'var(--color-accent)', b: '#c2570c' };

/** Two versions of the forecast next to each other. Nothing here changes the real one. */
export default function ComparePlans({ body, version, real, current, events, highGrowth }: {
  body: ForecastBody; version: unknown; real: boolean;
  current: { retirementAge: number; age: number; growthPct: number; currency: string; target: number };
  events: any[]; highGrowth: string[];
}) {
  const [plans, setPlans] = useState<Pair | null>(null);
  const [withdrawal, setWithdrawal] = useState(4);
  const [results, setResults] = useState<{ a: any; b: any } | null>(null);
  const [failed, setFailed] = useState(false);
  const saveTimer = useRef<number | undefined>(undefined);
  const cur = current.currency;

  useEffect(() => {
    const earlier = Math.max(current.age + 1, current.retirementAge - 5);
    const fresh: Pair = { a: { name: 'Your current plan' }, b: { name: `Retire at ${earlier}`, retirement_age: earlier } };
    getSettings().then(s => {
      setWithdrawal(Number(s?.retirement_plan?.rate) || 4);
      setPlans(s?.compare_plans?.a && s?.compare_plans?.b ? s.compare_plans : fresh);
    }).catch(() => setPlans(fresh));
    return () => window.clearTimeout(saveTimer.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const key = plans && JSON.stringify([body, { ...plans.a, name: '' }, { ...plans.b, name: '' }]);
  useEffect(() => {
    if (!plans) return;
    let live = true;
    const timer = window.setTimeout(() => {
      // The plan's name goes along with its changes; the backend ignores it.
      Promise.all([plans.a, plans.b].map(p => getCombinedForecast({ ...body, overrides: p })))
        .then(([a, b]) => { if (live) { setResults({ a, b }); setFailed(false); } })
        .catch(() => { if (live) setFailed(true); });
    }, results ? 300 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [key, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (which: 'a' | 'b', patch: Partial<Plan>) => {
    if (!plans) return;
    const next = { ...plans, [which]: { ...plans[which], ...patch } };
    setPlans(next);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { updateSettings({ compare_plans: next }).catch(() => {}); }, 600);
  };

  const chart = useMemo(() => {
    if (!results) return [];
    const byYear = new Map<number, any>();
    for (const k of ['a', 'b'] as const) {
      for (const r of results[k].forecast) {
        byYear.set(r.year, { ...(byYear.get(r.year) ?? { year: r.year, age: r.age }), [k]: real ? r.total / r.deflator : r.total });
      }
    }
    return [...byYear.values()].sort((x, y) => x.year - y.year);
  }, [results, real]);

  if (!plans) return null;
  const c = (v: number) => money(v, cur, { compact: true });
  const planEvents = events.filter(e => e.type !== 'down_payment_target');

  const rows: { label: string; hint?: string; a: string; b: string; diff?: string; better?: boolean | null }[] = [];
  if (results) {
    const { a, b } = results;
    const amount = (label: string, va: number, vb: number, hint?: string) => rows.push({
      label, hint, a: c(va), b: c(vb),
      diff: Math.abs(vb - va) < 1 ? 'Same' : `${vb > va ? '+' : '−'}${c(Math.abs(vb - va))}`, better: Math.abs(vb - va) < 1 ? null : vb > va,
    });
    const end = (f: any) => f.forecast[f.forecast.length - 1];
    const val = (r: any) => (real ? r.total / r.deflator : r.total);
    rows.push({ label: 'Retire', a: `Age ${a.retirement_age}, ${a.retirement_year}`, b: `Age ${b.retirement_age}, ${b.retirement_year}` });
    amount('Net worth at retirement', val(end(a)), val(end(b)));
    const firstEnd = Math.min(a.retirement_year, b.retirement_year);
    if (a.retirement_year !== b.retirement_year) {
      const at = (f: any) => f.forecast.find((r: any) => r.year === firstEnd);
      amount(`Net worth at age ${firstEnd - a.birth_year}`, val(at(a)), val(at(b)), 'The same date for both');
    }
    const income = (f: any) => spendablePot(end(f)) * withdrawal / 100;
    amount('Yearly income it could pay', income(a), income(b), `Drawing ${withdrawal}% a year, before tax, in today’s dollars. Leaves out your home`);
    if (current.target > 0) {
      rows.push({ label: 'Target reached', a: a.target_hit_age ? `Age ${a.target_hit_age}` : 'Not by retirement', b: b.target_hit_age ? `Age ${b.target_hit_age}` : 'Not by retirement' });
    }
    if (a.warnings.length || b.warnings.length) {
      const w = (f: any) => (f.warnings.length ? `From ${f.warnings[0].year}` : 'Never');
      rows.push({ label: 'Money runs short', a: w(a), b: w(b) });
    }
  }

  return (
    <Panel title="Compare two plans" sub="Try retiring earlier, saving more, or leaving out a big purchase. Nothing here changes your real forecast. Leave a box empty to use your current setting.">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {(['a', 'b'] as const).map(k => {
          const p = plans[k];
          const skipped = new Set(p.exclude_events ?? []);
          const numeric = (v: string) => (v === '' ? null : Number(v));
          return (
            <fieldset key={k} className="rounded-lg p-4" style={{ border: '1px solid var(--color-border)', borderTop: `3px solid ${COLORS[k]}` }}>
              <legend className="sr-only">{k === 'a' ? 'First plan' : 'Second plan'}</legend>
              <label className="form-label" htmlFor={`plan-${k}-name`}>Name</label>
              <input id={`plan-${k}-name`} className="form-input font-semibold" value={p.name} maxLength={40} onChange={e => update(k, { name: e.target.value })} />
              <div className="grid grid-cols-3 gap-3 mt-3">
                <div>
                  <label className="form-label" htmlFor={`plan-${k}-age`}>Retire at age</label>
                  <input id={`plan-${k}-age`} type="number" min={current.age + 1} max={99} className="form-input" placeholder={String(current.retirementAge)}
                    value={p.retirement_age ?? ''} onChange={e => update(k, { retirement_age: numeric(e.target.value) })} />
                </div>
                <div>
                  <label className="form-label" htmlFor={`plan-${k}-extra`}>Extra a month</label>
                  <div className="affix"><span>{currencySymbol(cur)}</span><input id={`plan-${k}-extra`} type="number" step={50} placeholder="0"
                    value={p.extra_monthly ?? ''} onChange={e => update(k, { extra_monthly: numeric(e.target.value) })} /></div>
                </div>
                <div>
                  <label className="form-label" htmlFor={`plan-${k}-raise`}>Savings rise by</label>
                  <div className="affix"><input id={`plan-${k}-raise`} type="number" step={0.5} min={0} max={20} placeholder={String(current.growthPct)}
                    value={p.contribution_growth_pct ?? ''} onChange={e => update(k, { contribution_growth_pct: numeric(e.target.value) })} /><span>%</span></div>
                </div>
              </div>
              {planEvents.length > 0 && (
                <div className="mt-3">
                  <span className="form-label">Life events in this plan</span>
                  <div className="flex flex-wrap gap-2">
                    {planEvents.map(e => (
                      <button key={e.id} type="button" className="chip" aria-pressed={!skipped.has(e.id)}
                        onClick={() => { const next = new Set(skipped); if (next.has(e.id)) next.delete(e.id); else next.add(e.id); update(k, { exclude_events: [...next] }); }}>
                        {e.label} ({e.year})
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {highGrowth.length > 0 && (
                <div className="mt-3 flex items-center gap-3">
                  <Switch checked={!!p.typical_growth} onChange={v => update(k, { typical_growth: v })} label={`Use typical growth in ${p.name}`} />
                  <span className="text-[13px] muted">Use typical growth for {highGrowth.join(', ')}</span>
                </div>
              )}
            </fieldset>
          );
        })}
      </div>

      {failed && <p className="text-[13px] text-negative mt-4">These plans couldn’t be worked out. Check the numbers and try again.</p>}
      {results && !failed && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mt-5 items-start">
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th><span className="sr-only">Measure</span></th>
                <th className="num"><span className="swatch mr-1.5" style={{ background: COLORS.a, display: 'inline-block' }} />{plans.a.name || 'First plan'}</th>
                <th className="num"><span className="swatch mr-1.5" style={{ background: COLORS.b, display: 'inline-block' }} />{plans.b.name || 'Second plan'}</th>
                <th className="num">Difference</th></tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.label}>
                    <td><p style={{ color: 'var(--color-text)' }}>{r.label}</p>{r.hint && <p className="text-[12px] faint" style={{ maxWidth: 220, whiteSpace: 'normal' }}>{r.hint}</p>}</td>
                    <td className="num whitespace-nowrap">{r.a}</td><td className="num whitespace-nowrap">{r.b}</td>
                    <td className={`num whitespace-nowrap ${r.better == null ? 'faint' : r.better ? 'text-positive' : 'text-negative'}`}>{r.diff ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <p className="text-[13px] muted mb-2">Net worth, in {real ? 'today’s' : 'future'} dollars. Each line ends at retirement.</p>
            <div style={{ height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chart} margin={{ top: 8, right: 12, bottom: 0, left: 4 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="year" tickLine={false} axisLine={{ stroke: 'var(--color-border-2)' }} minTickGap={24} />
                  <YAxis tickFormatter={v => c(v as number)} width={64} tickLine={false} axisLine={false} />
                  <Tooltip labelFormatter={(y: any) => `End of ${y}`} formatter={(v: any, n: any) => [money(Number(v), cur), n]} contentStyle={{ borderRadius: 8, fontSize: 13 }} />
                  <Line dataKey="a" name={plans.a.name || 'First plan'} stroke={COLORS.a} strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line dataKey="b" name={plans.b.name || 'Second plan'} stroke={COLORS.b} strokeWidth={2} strokeDasharray="7 4" dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}
