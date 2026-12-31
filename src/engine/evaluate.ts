import coef from './coefficients.json';
import { pairKey } from '../data/catalogue';
import type { Catalogue, Check, Design, EquipmentId, Evaluation, Part, Requirements, SlotId, TestResult, Totals } from './types';

const HOTEL = coef.hotel_load_kw.value;
const GRID = coef.grid_kg_co2_per_kwh.value;
export const DEFAULT_LOAD = coef.default_load_pct.value;

export const EQUIPMENT: Record<EquipmentId, { label: string; slot: SlotId; feature: string }> = {
  aft_winch: { label: 'Aft towing winch', slot: 'winch', feature: 'aft_winch' },
  render_recovery: { label: 'Render-recovery winch', slot: 'winch', feature: 'render_recovery' },
  bow_staple: { label: 'Bow staple', slot: 'deckgear', feature: 'bow_staple' },
  fenders: { label: 'Fenders', slot: 'deckgear', feature: 'fenders' },
  tow_hook: { label: 'Tow hook', slot: 'deckgear', feature: 'tow_hook' },
  fifi1: { label: 'Fire-fighting FiFi 1', slot: 'firefighting', feature: 'fifi1' },
  view_360: { label: '360-degree wheelhouse view', slot: 'wheelhouse', feature: 'view_360' },
  generator: { label: 'Backup generator', slot: 'generator', feature: 'generator' },
  position_keeping: { label: 'Position-keeping assist', slot: 'control', feature: 'position_keeping' },
};

export const berths = (p: Part) => Number(p.features.find((f) => f.startsWith('crew_'))?.slice(5) ?? 0);
export const weeksUntil = (iso: string, now = new Date()) => Math.floor((Date.parse(iso) - now.getTime()) / 6048e5);

export const money = (n: number) => `S$${(n / 1e6).toFixed(2)}M`;
export const sgd = (n: number) => `S$${Math.round(n).toLocaleString('en-US')}`;
const f1 = (n: number) => n.toFixed(1);

/** Sums and formulas for a set of parts. Used by both the search and the UI, so they cannot disagree. */
export function totalsOf(parts: Part[], loadPct: number): Totals {
  let costLow = 0, cost = 0, costHigh = 0, lead = 0, mass = 0, co2 = 0, q = 0, warranty = Infinity;
  let hull: Part | undefined, motor: Part | undefined, thr: Part | undefined, bat: Part | undefined, chg: Part | undefined;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], c = p.cost.median * p.qty;
    costLow += p.cost.low * p.qty; cost += c; costHigh += p.cost.high * p.qty;
    if (p.lead > lead) lead = p.lead;
    if (p.warranty < warranty) warranty = p.warranty;
    mass += p.mass * p.qty; co2 += p.co2 * p.qty; q += c * (p.quality + p.supplierQuality) / 2;
    if (p.slot === 'hull') hull = p; else if (p.slot === 'propulsion') motor = p; else if (p.slot === 'thrusters') thr = p; else if (p.slot === 'battery') bat = p; else if (p.slot === 'charging') chg = p;
  }
  const installedKw = motor && thr ? Math.min(motor.powerKw, thr.powerKw) * thr.qty : 0;
  const displacement = (hull?.hull?.displacement ?? 0) + mass;
  const loadKw = installedKw ? installedKw * loadPct / 100 / motor!.eff + HOTEL : 0;
  const usableKwh = bat ? bat.capacityKwh * bat.dod : 0;
  return {
    costLow, cost, costHigh, lead, installedKw, displacement, loadKw, usableKwh,
    bollardPull: thr ? installedKw * thr.bpPerKw : 0,
    speed: hull && installedKw ? Math.cbrt(installedKw * hull.hull!.admiraltyC / Math.cbrt(displacement) ** 2) : 0,
    endurance: loadKw ? usableKwh / loadKw : 0,
    charge: chg ? usableKwh / (chg.powerKw * chg.eff) : 0,
    quality: cost ? q / cost : 0, warranty: Number.isFinite(warranty) ? warranty : 0,
    co2: co2 + loadKw * GRID,
  };
}

/** Why two parts cannot be installed together, or null when they fit. */
export function conflict(cat: Catalogue, a: Part, b: Part): string | null {
  const deny = cat.denied.get(pairKey(a.id, b.id));
  if (deny) return deny.reason;
  if (a.voltage && b.voltage && a.voltage !== b.voltage) return `${a.voltage} V and ${b.voltage} V equipment cannot share the DC bus`;
  for (const [x, y] of [[a, b], [b, a]]) {
    if (x.slot === 'propulsion' && y.slot === 'thrusters' && y.powerKw < x.powerKw) return `The ${x.powerKw} kW motor exceeds the ${y.powerKw} kW thruster rating`;
    if (x.slot === 'propulsion' && y.slot === 'switchboard' && y.powerKw < x.powerKw * x.qty) return `The ${y.powerKw} kW switchboard is below ${x.powerKw * x.qty} kW of installed motors`;
    if (x.hull && y.slot === 'battery' && y.mass > x.hull.maxBatteryT) return `The ${y.mass} t battery exceeds this hull's ${x.hull.maxBatteryT} t battery space`;
    if (x.hull && y.slot === 'propulsion' && y.powerKw * y.qty > x.hull.maxKw) return `${y.powerKw * y.qty} kW exceeds this hull's ${x.hull.maxKw} kW limit`;
  }
  return null;
}

/** Does a part supply every must-have the client asked for in its slot? Returns what is missing. */
export function unmetInSlot(p: Part, req: Requirements): string[] {
  const out = (req.equipment.value ?? []).filter((e) => EQUIPMENT[e].slot === p.slot && !p.features.includes(EQUIPMENT[e].feature)).map((e) => EQUIPMENT[e].label);
  if (p.slot === 'wheelhouse' && req.crew.value && berths(p) < req.crew.value) out.push(`Berths for ${req.crew.value} crew`);
  if (p.slot === 'winch' && req.winchBrake.value && p.brakeT < req.winchBrake.value) out.push(`Winch brake of ${req.winchBrake.value} t`);
  return out;
}

export const slotNeeded = (cat: Catalogue, slot: SlotId, req: Requirements) =>
  cat.slots.find((s) => s.id === slot)!.required || (slot === 'generator' && req.propulsion.value === 'hybrid') || (req.equipment.value ?? []).some((e) => EQUIPMENT[e].slot === slot);

export const partsOf = (cat: Catalogue, d: Design) => cat.slots.flatMap((s) => (d[s.id] && cat.byId.get(d[s.id]!)) || []);

/** Requirement misses as relative numbers. The search ranks by these; `evaluate` turns them into checks. */
export function limitMisses(t: Totals, hull: Part | undefined, req: Requirements, weeks: number | null) {
  const under = (v: number, f: { value: number | null }) => (f.value ? Math.max(0, (f.value - v) / f.value) : 0);
  const over = (v: number, f: { value: number | null }) => (f.value ? Math.max(0, (v - f.value) / f.value) : 0);
  const len = hull?.hull?.length ?? 0;
  return {
    bollardPull: under(t.bollardPull, req.bollardPull), speed: under(t.speed, req.speed), endurance: under(t.endurance, req.endurance),
    chargeTime: over(t.charge, req.chargeTime), lengthMin: under(len, req.lengthMin), lengthMax: over(len, req.lengthMax),
    budget: over(t.cost, req.budget), deliveryBy: weeks === null ? 0 : Math.max(0, (t.lead - weeks) / Math.max(1, weeks)),
  };
}
export type LimitKey = keyof ReturnType<typeof limitMisses>;

export function evaluate(cat: Catalogue, d: Design, req: Requirements): Evaluation {
  const parts = partsOf(cat, d);
  const load = req.loadPct.value ?? DEFAULT_LOAD;
  const t = totalsOf(parts, load);
  const get = (s: SlotId) => parts.find((p) => p.slot === s);
  const hull = get('hull'), weeks = req.deliveryBy.value ? weeksUntil(req.deliveryBy.value) : null;
  const miss = limitMisses(t, hull, req, weeks);
  const checks: Check[] = [];
  const limit = (id: LimitKey, label: string, value: string, required: string) => {
    const f = req[id];
    if (f.value !== null) checks.push({ id, label, ok: miss[id] === 0, level: f.level, value, required, miss: miss[id], reason: miss[id] ? `${id === 'budget' ? 'Median cost' : id === 'deliveryBy' ? 'The longest lead time' : label} is ${value}; the client needs ${required}` : undefined });
  };
  limit('bollardPull', 'Bollard pull', `${f1(t.bollardPull)} t`, `at least ${req.bollardPull.value} t`);
  limit('endurance', 'Endurance', `${f1(t.endurance)} h`, `at least ${req.endurance.value} h at ${load}% load`);
  limit('speed', 'Free-running speed', `${f1(t.speed)} kn`, `at least ${req.speed.value} kn`);
  limit('chargeTime', 'Charge time', `${t.charge.toFixed(2)} h`, `at most ${req.chargeTime.value} h`);
  limit('lengthMin', 'Length (shortest)', `${hull?.hull?.length ?? 0} m`, `at least ${req.lengthMin.value} m`);
  limit('lengthMax', 'Length (longest)', `${hull?.hull?.length ?? 0} m`, `at most ${req.lengthMax.value} m`);
  limit('budget', 'Budget', money(t.cost), `at most ${money(req.budget.value ?? 0)}`);
  limit('deliveryBy', 'Delivery', `${t.lead} weeks`, `within ${weeks} weeks`);

  const missing = cat.slots.filter((s) => !d[s.id] && slotNeeded(cat, s.id, req)).map((s) => s.id);
  const hardFail = (id: string, label: string, value: string, required: string, reason: string) => checks.push({ id, label, ok: false, level: 'hard', value, required, reason, miss: 1 });
  missing.forEach((s) => hardFail(`slot_${s}`, cat.slots.find((x) => x.id === s)!.name, 'empty', 'a part', `No part is fitted in ${cat.slots.find((x) => x.id === s)!.name}`));

  for (const e of req.equipment.value ?? []) {
    const { label, slot, feature } = EQUIPMENT[e], p = get(slot);
    if (p) checks.push({ id: `eq_${e}`, label, ok: p.features.includes(feature), level: 'hard', value: p.features.includes(feature) ? 'fitted' : 'not fitted', required: 'must have', miss: p.features.includes(feature) ? 0 : 1, reason: p.features.includes(feature) ? undefined : `${p.name} does not provide: ${label}` });
  }
  const wh = get('wheelhouse');
  if (wh && req.crew.value) { const n = berths(wh), ok = n >= req.crew.value; checks.push({ id: 'crew', label: 'Crew berths', ok, level: 'hard', value: String(n), required: `at least ${req.crew.value}`, miss: ok ? 0 : 1, reason: ok ? undefined : `The wheelhouse has ${n} berths; the client needs ${req.crew.value}` }); }
  const win = get('winch');
  if (win && req.winchBrake.value) { const ok = win.brakeT >= req.winchBrake.value; checks.push({ id: 'winchBrake', label: 'Winch brake', ok, level: 'hard', value: `${win.brakeT} t`, required: `at least ${req.winchBrake.value} t`, miss: ok ? 0 : 1, reason: ok ? undefined : `The winch brake holds ${win.brakeT} t; the client needs ${req.winchBrake.value} t` }); }
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].source === 'none') hardFail(`src_${parts[i].id}`, 'Availability', 'no source', 'stock or supplier', `${parts[i].name} is out of stock and has no active supplier`);
    for (let j = i + 1; j < parts.length; j++) { const why = conflict(cat, parts[i], parts[j]); if (why) hardFail(`fit_${parts[i].id}_${parts[j].id}`, 'Compatibility', 'does not fit', 'compatible parts', why); }
  }

  const pass = (id: LimitKey) => (req[id].value === null ? null : miss[id] === 0);
  const thr = get('thrusters'), chg = get('charging'), mot = get('propulsion');
  const tests: TestResult[] = [
    { id: 'bollardPull', label: 'Bollard pull', value: `${f1(t.bollardPull)} t`, required: req.bollardPull.value ? `≥ ${req.bollardPull.value} t` : 'not specified', pass: pass('bollardPull'), formula: 'nozzle factor × total thruster power', inputs: `${thr?.bpPerKw ?? 0} t/kW × ${t.installedKw} kW` },
    { id: 'speed', label: 'Free-running speed', value: `${f1(t.speed)} kn`, required: req.speed.value ? `≥ ${req.speed.value} kn` : 'not specified', pass: pass('speed'), formula: '(power × Admiralty coefficient ÷ displacement^(2/3))^(1/3)', inputs: `${t.installedKw} kW, C ${hull?.hull?.admiraltyC ?? 0}, ${Math.round(t.displacement)} t` },
    { id: 'endurance', label: 'Endurance', value: `${f1(t.endurance)} h`, required: req.endurance.value ? `≥ ${req.endurance.value} h` : 'not specified', pass: pass('endurance'), formula: 'usable energy ÷ (duty load ÷ drive efficiency + hotel load)', inputs: `${Math.round(t.usableKwh)} kWh ÷ (${load}% × ${t.installedKw} kW ÷ ${mot?.eff ?? 0} + ${HOTEL} kW)` },
    { id: 'chargeTime', label: 'Shore charging', value: `${t.charge.toFixed(2)} h`, required: req.chargeTime.value ? `≤ ${req.chargeTime.value} h` : 'not specified', pass: pass('chargeTime'), formula: 'usable energy ÷ (charger power × efficiency)', inputs: `${Math.round(t.usableKwh)} kWh ÷ (${chg?.powerKw ?? 0} kW × ${chg?.eff ?? 0})` },
  ];
  return { totals: t, checks, tests, missing, feasible: checks.every((c) => c.ok || c.level === 'target') };
}
