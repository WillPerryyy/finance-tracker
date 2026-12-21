import { useEffect, useState } from 'react';
import { ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { getForecastRange, type ForecastBody } from '../../api/client';
import { Panel, Segmented, Stat } from '../ui';
import { money } from '../../lib/format';

/** A simulation can't show certainty, so the ends are never rounded to 0% or 100%. */
const chanceLabel = (p: number) => (p > 0.99 ? 'Over 99%' : p < 0.01 ? 'Under 1%' : `${Math.round(p * 100)}%`);

/** How far good and poor markets could move the forecast. */
export default function MarketRange({ body, version, real, target, retireYear, highGrowth }: {
  body: ForecastBody; version: unknown; real: boolean; target: number; retireYear: number; highGrowth: string[];
}) {
  const [basis, setBasis] = useState<'yours' | 'typical'>('yours');
  const [data, setData] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const typical = basis === 'typical' && highGrowth.length > 0;
  const key = JSON.stringify(body);

  useEffect(() => {
    let current = true;
    getForecastRange({ ...body, overrides: typical ? { typical_growth: true } : undefined })
      .then(d => { if (current) { setData(d); setFailed(false); } })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [key, typical, version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <Panel title="Good and poor markets"><p className="muted">The range couldn’t be worked out. Reopen this page to try again.</p></Panel>;
  if (!data) return <Panel title="Good and poor markets"><div style={{ height: 380 }} aria-busy="true" /></Panel>;

  const cur = data.currency;
  const scale = (r: any, v: number) => (real ? v / r.deflator : v);
  const chart = data.rows.map((r: any, i: number) => ({
    year: r.year, age: r.age,
    low: scale(r, r.low), high: scale(r, r.high), band: [scale(r, r.low), scale(r, r.high)], expected: scale(r, r.expected),
    typical: data.typical ? scale(r, data.typical.totals[i]) : null,
  }));
  const last = chart[chart.length - 1];
  const chance = data.chance_of_target;
  const typicalEnd = data.typical ? (real ? data.typical.at_retirement_real : data.typical.at_retirement) : null;
  const c = (v: number) => money(v, cur, { compact: true });

  return (
    <Panel
      title="Good and poor markets"
      sub={`Markets don’t grow in a straight line. This runs your plan through ${data.runs} random market histories and shows where most of them land, in ${real ? 'today’s' : 'future'} dollars.`}
      actions={highGrowth.length > 0 ? (
        <Segmented label="Growth rates used" value={basis} onChange={setBasis}
          options={[{ value: 'yours', label: 'Your growth rates' }, { value: 'typical', label: 'Typical growth' }]} />
      ) : undefined}
      flush
    >
      <div className="stat-row" style={{ ['--cols' as any]: 4, borderBottom: '1px solid var(--color-border)' }}>
        <Stat label="Poor markets" value={c(last.low)} note="1 in 10 end up below this" />
        <Stat label="Expected" value={c(last.expected)} note={`At retirement in ${retireYear}`} />
        <Stat label="Good markets" value={c(last.high)} note="1 in 10 end up above this" />
        <Stat label="Chance of reaching your target" value={chance === null ? 'No target' : chanceLabel(chance)}
          tone={chance === null ? undefined : chance >= 0.75 ? 'good' : chance >= 0.5 ? 'warn' : 'bad'}
          note={chance === null ? 'Set one in Settings' : `${money(target, cur, { compact: true })} by ${retireYear}`} />
      </div>
      <div className="panel-body">
        {typicalEnd !== null && (
          <p className="callout callout-warn mb-4">
            {highGrowth.join(', ')} {highGrowth.length === 1 ? 'is' : 'are'} set to grow unusually fast. At a typical rate for that kind of account you’d retire with <strong>{c(typicalEnd)}</strong> instead of {c(last.expected)}. That’s the dashed line.
          </p>
        )}
        {typical && <p className="callout callout-info mb-4">Using a typical rate for {highGrowth.join(', ')} here. Your saved growth rates haven’t changed.</p>}
        <div style={{ height: 280 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chart} margin={{ top: 8, right: 16, bottom: 0, left: 4 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="year" tickLine={false} axisLine={{ stroke: 'var(--color-border-2)' }} minTickGap={24} />
              <YAxis tickFormatter={v => c(v as number)} width={68} tickLine={false} axisLine={false} />
              <Tooltip cursor={{ stroke: 'var(--color-text-4)', strokeWidth: 1 }} content={({ active, payload }: any) => {
                if (!active || !payload?.length) return null;
                const r = payload[0].payload;
                return (
                  <div className="panel text-[13px]" style={{ padding: '10px 12px', minWidth: 210, boxShadow: '0 6px 20px rgba(20,27,36,0.14)' }}>
                    <p className="font-semibold mb-1">End of {r.year} <span className="faint font-normal">age {r.age}</span></p>
                    {([['Good markets', r.high], ['Expected', r.expected], ['Poor markets', r.low], ...(r.typical !== null ? [['Typical growth', r.typical]] : [])] as [string, number][]).map(([label, v]) => (
                      <p key={label} className="flex justify-between gap-6"><span className="muted">{label}</span><span className="num">{money(v, cur)}</span></p>
                    ))}
                  </div>
                );
              }} />
              <Area dataKey="band" stroke="none" fill="var(--color-accent)" fillOpacity={0.16} isAnimationActive={false} activeDot={false} />
              <Line dataKey="expected" stroke="var(--color-accent)" strokeWidth={2} dot={false} isAnimationActive={false} />
              {typicalEnd !== null && <Line dataKey="typical" stroke="var(--color-text-2)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <ul className="flex flex-wrap gap-x-6 gap-y-1 mt-3 text-[13px] muted">
          <li className="flex items-center gap-2"><span className="inline-block w-3 h-3 rounded-sm" style={{ background: 'var(--color-accent)', opacity: 0.25 }} /> 8 in 10 outcomes fall in here</li>
          <li className="flex items-center gap-2"><span className="inline-block w-3 h-[2px]" style={{ background: 'var(--color-accent)' }} /> Expected</li>
          {typicalEnd !== null && <li className="flex items-center gap-2"><span className="inline-block w-3 border-t-2 border-dashed" style={{ borderColor: 'var(--color-text-2)' }} /> With typical growth</li>}
        </ul>
        <p className="form-hint mt-2">An estimate from how much each type of account usually moves in a year, not a guarantee. Real markets can do worse.</p>
      </div>
    </Panel>
  );
}
