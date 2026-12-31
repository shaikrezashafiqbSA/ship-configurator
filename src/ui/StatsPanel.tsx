import { money, weeksUntil } from '../engine/evaluate';
import type { Catalogue, Evaluation, Part, Preset, PresetName, Requirements } from '../engine/types';

function Bar({ label, value, note, limit, limitText, max, dir, target, range }: { label: string; value: number; note: string; limit: number | null; limitText: string; max: number; dir: 'min' | 'max'; target?: boolean; range?: [number, number] }) {
  const ok = limit === null ? null : dir === 'min' ? value >= limit : value <= limit;
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / max) * 100))}%`;
  return (
    <div className="stat" data-state={ok === null ? 'none' : ok ? 'ok' : target ? 'warn' : 'bad'}>
      <div className="stat-head"><span>{label}</span><b>{note}</b></div>
      <div className="track"><i style={{ width: pct(value) }} />{range && <em style={{ left: pct(range[0]), width: `calc(${pct(range[1])} - ${pct(range[0])})` }} />}{limit !== null && <u style={{ left: pct(limit) }} />}</div>
      <div className="stat-foot"><span>{limitText}</span><span>{ok === null ? '' : ok ? 'Pass' : target ? 'Below target' : 'Fail'}</span></div>
    </div>
  );
}

export function PresetSwitch({ presets, active, evals, onPick }: { presets: Preset[]; active: PresetName | null; evals: Evaluation[]; onPick: (p: Preset) => void }) {
  return <div className="presets" role="group" aria-label="Design presets">{presets.map((p, i) => (
    <button key={p.name} aria-pressed={active === p.name} data-bad={!evals[i].feasible || undefined} onClick={() => onPick(p)}><span>{p.name}</span><b>{money(evals[i].totals.cost)}</b><small>{evals[i].feasible ? `Score ${p.score}` : 'Not feasible'}</small></button>))}</div>;
}

export function StatsPanel({ ev, req, parts, onShowTests }: { ev: Evaluation; req: Requirements; parts: Part[]; onShowTests: () => void }) {
  const t = ev.totals, weeks = req.deliveryBy.value ? weeksUntil(req.deliveryBy.value) : null;
  const fails = ev.checks.filter((c) => !c.ok && c.level === 'hard');
  const top = (limit: number | null, v: number) => Math.max(limit ?? 0, v) * 1.25 || 1;
  const single = parts.filter((p) => p.source === 'supplier' && p.suppliers.length === 1).length;
  const lim = (v: number | null, s: string) => (v === null ? 'No limit stated' : s);
  return <>
    <div className="verdict" data-ok={ev.feasible}><b>{ev.feasible ? 'Meets every hard requirement' : `${fails.length} hard requirement${fails.length > 1 ? 's' : ''} not met`}</b>{fails.length > 0 && <ul>{fails.map((f) => <li key={f.id}>{f.reason}.</li>)}</ul>}{req.unchecked.length > 0 && <p>{req.unchecked.length} client statement{req.unchecked.length > 1 ? 's' : ''} not checked. See the end of the requirements card.</p>}</div>
    <Bar label="Cost (median)" value={t.cost} note={money(t.cost)} range={[t.costLow, t.costHigh]} limit={req.budget.value} limitText={`${money(t.costLow)} to ${money(t.costHigh)}${req.budget.value ? `, budget ${money(req.budget.value)}` : ''}`} max={top(req.budget.value, t.costHigh)} dir="max" target={req.budget.level === 'target'} />
    <Bar label="Longest lead time" value={t.lead} note={`${t.lead} wk`} limit={weeks} limitText={lim(weeks, `${weeks} weeks to ${req.deliveryBy.value}`)} max={top(weeks, t.lead)} dir="max" target={req.deliveryBy.level === 'target'} />
    <Bar label="Bollard pull" value={t.bollardPull} note={`${t.bollardPull.toFixed(1)} t`} limit={req.bollardPull.value} limitText={lim(req.bollardPull.value, `At least ${req.bollardPull.value} t`)} max={top(req.bollardPull.value, t.bollardPull)} dir="min" target={req.bollardPull.level === 'target'} />
    <Bar label="Free-running speed" value={t.speed} note={`${t.speed.toFixed(1)} kn`} limit={req.speed.value} limitText={lim(req.speed.value, `At least ${req.speed.value} kn`)} max={top(req.speed.value, t.speed)} dir="min" target={req.speed.level === 'target'} />
    <Bar label="Endurance" value={t.endurance} note={`${t.endurance.toFixed(1)} h`} limit={req.endurance.value} limitText={lim(req.endurance.value, `At least ${req.endurance.value} h at ${req.loadPct.value ?? 30}% load`)} max={top(req.endurance.value, t.endurance)} dir="min" target={req.endurance.level === 'target'} />
    <Bar label="Charge time" value={t.charge} note={`${t.charge.toFixed(2)} h`} limit={req.chargeTime.value} limitText={lim(req.chargeTime.value, `At most ${req.chargeTime.value} h`)} max={top(req.chargeTime.value, t.charge)} dir="max" target={req.chargeTime.level === 'target'} />
    <dl className="readouts">
      <div><dt>Quality</dt><dd>{t.quality.toFixed(1)} / 5</dd></div><div><dt>Shortest warranty</dt><dd>{t.warranty} yr</dd></div>
      <div><dt>Emissions</dt><dd>{Math.round(t.co2)} kg CO2/h</dd></div><div><dt>From yard stock</dt><dd>{parts.filter((p) => p.source === 'stock').length} of {parts.length}</dd></div>
      <div><dt>Single-supplier parts</dt><dd>{single}</dd></div><div><dt>Under 3 past purchases</dt><dd>{parts.filter((p) => p.cost.fromCatalogue).length}</dd></div>
    </dl>
    <button className="ghost wide" onClick={onShowTests}>Show test formulas</button>
  </>;
}

export function DataSummary({ cat, onOpen }: { cat: Catalogue; onOpen: () => void }) {
  return <div className="summary"><h2>Available procurement</h2><p>Designs use only parts that are in the yard or have an active supplier.</p>
    <dl className="readouts"><div><dt>Parts in catalogue</dt><dd>{cat.parts.length}</dd></div><div><dt>Ready in yard</dt><dd>{cat.parts.filter((p) => p.source === 'stock').length}</dd></div><div><dt>To order</dt><dd>{cat.parts.filter((p) => p.source === 'supplier').length}</dd></div><div><dt>Unavailable</dt><dd>{cat.parts.filter((p) => p.source === 'none').length}</dd></div><div><dt>Active suppliers</dt><dd>{cat.suppliers.filter((s) => s.active).length}</dd></div><div><dt>Past purchases</dt><dd>{cat.purchases.length}</dd></div></dl>
    <button className="ghost wide" onClick={onOpen}>Use other procurement data</button></div>;
}
