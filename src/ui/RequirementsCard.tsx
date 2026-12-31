import { useEffect, useState } from 'react';
import { EQUIPMENT, sgd } from '../engine/evaluate';
import type { EquipmentId, Field, Requirements, WeightKey, Weights } from '../engine/types';
import { EQUAL_WEIGHTS } from '../engine/select';
import { openQuestions } from '../workflow';

type NumField = 'bollardPull' | 'speed' | 'endurance' | 'loadPct' | 'chargeTime' | 'lengthMin' | 'lengthMax' | 'crew' | 'winchBrake' | 'budget';
const NUMS: [NumField, string, string][] = [
  ['bollardPull', 'Bollard pull, at least', 't'], ['speed', 'Speed, at least', 'kn'], ['endurance', 'Endurance, at least', 'h'], ['loadPct', 'Average load', '%'], ['chargeTime', 'Charge time, at most', 'h'],
  ['lengthMin', 'Length, at least', 'm'], ['lengthMax', 'Length, at most', 'm'], ['crew', 'Crew berths, at least', ''], ['winchBrake', 'Winch brake, at least', 't'], ['budget', 'Budget, at most', 'S$'],
];
/** Limits the engine can treat as either a must or a target. */
const SWITCHABLE = new Set(['bollardPull', 'speed', 'endurance', 'chargeTime', 'lengthMin', 'lengthMax', 'budget', 'deliveryBy']);
const WEIGHTS: [WeightKey, string][] = [['cost', 'Cost'], ['lead', 'Lead time'], ['performance', 'Performance'], ['quality', 'Quality'], ['emissions', 'Emissions']];

/** Commits on blur or Enter, so half-typed numbers never reach the engine. */
function Entry({ value, type, label, placeholder, onCommit }: { value: string; type: string; label: string; placeholder?: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => { if (draft !== value) onCommit(draft); };
  return <input aria-label={label} type={type === 'date' ? 'date' : 'text'} inputMode={type === 'number' ? 'decimal' : undefined} placeholder={placeholder} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />;
}

export function RequirementsCard({ req, onChange, onRebuild, stale, locked }: { locked: boolean; req: Requirements; onChange: (r: Requirements) => void; onRebuild: () => void; stale: boolean }) {
  const set = <K extends keyof Requirements>(k: K, patch: Partial<Field<unknown>>) => onChange({ ...req, [k]: { ...(req[k] as Field<unknown>), candidates: undefined, note: undefined, edited: true, ...patch } });
  const cell = (k: keyof Requirements, label: string, control: React.ReactNode, fmt: (v: never) => string = String) => {
    const f = req[k] as Field<never>;
    const open = f.value === null;
    return <div className="req" key={k} data-open={open || undefined} data-ask={!!f.candidates || undefined}>
      <div className="req-head"><span>{label}</span>{!open && SWITCHABLE.has(k) && <button title="Switch between must-have and target" onClick={() => onChange({ ...req, [k]: { ...f, level: f.level === 'hard' ? 'target' : 'hard' } })}>{f.level === 'hard' ? 'must' : 'target'}</button>}</div>
      {control}
      {f.candidates && <div className="picks">{f.candidates.map((c, i) => <button key={i} title={c.source} onClick={() => set(k, { value: c.value, source: c.source })}>Use {fmt(c.value)}</button>)}</div>}
      {f.note && <p className="note">{f.note}</p>}
      {f.edited && !f.source?.startsWith('Set in') ? <p className="src">{f.source ? `Edited. Client wrote: “${f.source}”` : 'Entered by you'}</p> : f.source ? <p className="src" title={f.source}>“{f.source}”</p> : !f.note && <p className="src">Not stated in the document{k === 'loadPct' ? '. 30% is assumed' : ''}</p>}
    </div>;
  };
  const items = req.equipment.value ?? [], w = req.weights.value ?? EQUAL_WEIGHTS;
  const setWeight = (k: WeightKey, v: string) => { const n = Number(v); if (!(n >= 0) || v === '') return; const next = { ...w, [k]: n / 100 } as Weights, sum = Object.values(next).reduce((a, b) => a + b, 0); if (sum > 0) set('weights', { value: Object.fromEntries(Object.entries(next).map(([q, x]) => [q, x / sum])) }); };
  const open = openQuestions(req);

  return <section className="card" inert={locked} aria-label="Requirements card">
    <header><h2>Requirements</h2><span className="doc" title={req.title}>{req.title}</span>{open > 0 && <span className="flag">{open} need{open > 1 ? '' : 's'} your answer</span>}{stale && <button className="primary small" onClick={onRebuild}>Rebuild presets</button>}</header>
    <div className="reqs">
      {NUMS.map(([k, label, unit]) => cell(k, label, <div className="entry">{unit === 'S$' && <span>S$</span>}<Entry label={label} type="number" placeholder="not stated" value={req[k].value === null ? '' : k === 'budget' ? req[k].value!.toLocaleString('en-US') : String(Number(req[k].value!.toFixed(2)))} onCommit={(v) => { const n = Number(v.replace(/,/g, '')); set(k, { value: v.trim() && n > 0 ? n : null }); }} />{unit && unit !== 'S$' && <span>{unit}</span>}</div>, k === 'budget' ? ((v: number) => sgd(v)) as never : ((v: number) => `${v} ${unit}`) as never))}
      {cell('deliveryBy', 'Delivery, no later than', <div className="entry"><Entry label="Delivery" type="date" value={req.deliveryBy.value ?? ''} onCommit={(v) => set('deliveryBy', { value: v || null })} /></div>)}
      {cell('propulsion', 'Propulsion', <div className="entry"><select aria-label="Propulsion" value={req.propulsion.value ?? ''} onChange={(e) => set('propulsion', { value: e.target.value })}><option value="" disabled>not stated</option><option value="electric">Battery-electric</option><option value="hybrid">Hybrid (adds generator)</option></select></div>)}
      <div className="req span"><div className="req-head"><span>Must-have equipment</span></div>
        <div className="chips">{(Object.keys(EQUIPMENT) as EquipmentId[]).map((e) => <button key={e} aria-pressed={items.includes(e)} onClick={() => set('equipment', { value: items.includes(e) ? items.filter((x) => x !== e) : [...items, e] })}>{EQUIPMENT[e].label}</button>)}</div>
        {req.equipment.note && <p className="note">{req.equipment.note}</p>}{req.equipment.source && <p className="src" title={req.equipment.source}>“{req.equipment.source}”</p>}</div>
      <div className="req span"><div className="req-head"><span>Priorities for the Balanced preset (%)</span></div>
        <div className="weights">{WEIGHTS.map(([k, l]) => <label key={k}>{l}<Entry label={l} type="number" value={String(Math.round(w[k] * 100))} onCommit={(v) => setWeight(k, v)} /></label>)}</div>
        {req.weights.note && <p className="note">{req.weights.note}</p>}</div>
      {req.unchecked.length > 0 && <div className="req full"><div className="req-head"><span>Not checked by this tool. Read these yourself</span></div><ul>{req.unchecked.map((u) => <li key={u}>{u}</li>)}</ul></div>}
    </div>
  </section>;
}
