// Seeded generator for the mock procurement data. Everything is synthetic.
// Run: npm run data
import { mkdirSync, writeFileSync } from 'node:fs';

let state = 42;
const rnd = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a: number, b: number) => a + rnd() * (b - a);
const int = (a: number, b: number) => Math.floor(between(a, b + 1));
const pick = <T,>(xs: T[]) => xs[int(0, xs.length - 1)];
const round = (n: number, d = 0) => Number(n.toFixed(d));

type Row = Record<string, string | number>;
const out = new URL('../data/sample/', import.meta.url);
mkdirSync(out, { recursive: true });
const write = (name: string, rows: Row[]) => {
  const cols = Object.keys(rows[0]);
  const esc = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  writeFileSync(new URL(`${name}.csv`, out), [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n') + '\n');
  console.log(name.padEnd(14), rows.length);
};

const slots: Row[] = [
  ['hull', 'Hull and outfitting', 1, 'always'],
  ['propulsion', 'Propulsion motors and drives', 2, 'always'],
  ['thrusters', 'Azimuth thrusters', 2, 'always'],
  ['battery', 'Battery bank', 1, 'always'],
  ['switchboard', 'DC switchboard', 1, 'always'],
  ['charging', 'Shore charging', 1, 'always'],
  ['generator', 'Backup generator', 1, 'if_requested'],
  ['winch', 'Towing winch', 1, 'always'],
  ['firefighting', 'Fire-fighting', 1, 'if_requested'],
  ['deckgear', 'Fenders and deck gear', 1, 'always'],
  ['wheelhouse', 'Wheelhouse and accommodation', 1, 'always'],
  ['control', 'Control and navigation', 1, 'always'],
].map(([slot_id, name, qty, required_for]) => ({ slot_id, name, qty, required_for }));

const parts: Row[] = [];
const counters: Record<string, number> = {};
const prefix: Record<string, string> = { hull: 'HUL', propulsion: 'MOT', thrusters: 'THR', battery: 'BAT', switchboard: 'SWB', charging: 'CHG', generator: 'GEN', winch: 'WIN', firefighting: 'FIF', deckgear: 'DCK', wheelhouse: 'WHL', control: 'CTL' };
const add = (slot_id: string, name: string, s: Row) => {
  counters[slot_id] = (counters[slot_id] ?? 0) + 1;
  parts.push({
    part_id: `${prefix[slot_id]}-${String(counters[slot_id]).padStart(2, '0')}`, slot_id, name,
    power_kw: '', capacity_kwh: '', voltage_v: '', dod_pct: '', efficiency_pct: '', bp_t_per_kw: '', brake_t: '', mass_t: 0, features: '',
    quality_rating: 3, warranty_years: 2, co2_kg_per_op_hour: 0, catalogue_price_sgd: 0, status: 'active', ...s,
    ...(s.catalogue_price_sgd ? { catalogue_price_sgd: Math.round(Number(s.catalogue_price_sgd) / 500) * 500 } : {}),
  });
};

const hulls: Row[] = [];
([
  // name, length, beam, draft, base displacement, max kW, admiralty C, max battery t, price, quality
  ['Compact 22', 22.4, 10.2, 4.1, 325, 3100, 41, 58, 3_050_000, 3.5],
  ['Harbour 24', 24.4, 11.2, 4.4, 385, 3700, 43, 78, 3_550_000, 4],
  ['Harbour 25 wide-beam', 25.2, 12.2, 4.6, 425, 4300, 43, 98, 3_900_000, 4],
  ['Terminal 26', 26.6, 11.8, 4.6, 440, 4600, 45, 106, 4_250_000, 4.5],
  ['Terminal 28 fine-entry', 27.8, 11.6, 4.7, 455, 5000, 47.5, 112, 4_850_000, 4.5],
  ['Coastal 32', 31.8, 13.0, 5.2, 610, 6600, 49, 160, 5_900_000, 4],
] as [string, number, number, number, number, number, number, number, number, number][]).forEach(([n, l, b, d, disp, kw, c, bat, price, q]) => {
  add('hull', `${n} hull, ${l} m x ${b} m`, { mass_t: 0, quality_rating: q, warranty_years: 2, co2_kg_per_op_hour: round(disp / 55, 1), catalogue_price_sgd: price });
  hulls.push({ hull_id: parts.at(-1)!.part_id as string, length_m: l, beam_m: b, draft_m: d, displacement_t: disp, max_installed_kw: kw, admiralty_c: c, max_battery_t: bat });
});

for (const kw of [1400, 1550, 1650, 1800, 2000, 2250]) {
  add('propulsion', `Induction motor and drive, ${kw} kW, 750 V`, { power_kw: kw, voltage_v: 750, efficiency_pct: 92.5, mass_t: round(kw / 235, 1), quality_rating: 3.5, warranty_years: 2, co2_kg_per_op_hour: 1.6, catalogue_price_sgd: kw * 205 });
  add('propulsion', `Permanent-magnet motor and drive, ${kw} kW, 1000 V`, { power_kw: kw, voltage_v: 1000, efficiency_pct: 96, mass_t: round(kw / 340, 1), quality_rating: 4.5, warranty_years: 3, co2_kg_per_op_hour: 1.1, catalogue_price_sgd: kw * 268 });
}
for (const kw of [1500, 1700, 1900, 2300]) {
  add('thrusters', `Azimuth thruster, standard nozzle, ${kw} kW`, { power_kw: kw, bp_t_per_kw: 0.015, mass_t: round(kw / 88, 1), quality_rating: 3, warranty_years: 1, co2_kg_per_op_hour: 1.5, catalogue_price_sgd: kw * 252 });
  add('thrusters', `Azimuth thruster, high-thrust nozzle, ${kw} kW`, { power_kw: kw, bp_t_per_kw: 0.0157, mass_t: round(kw / 92, 1), quality_rating: 4, warranty_years: 2, co2_kg_per_op_hour: 1.2, catalogue_price_sgd: kw * 305 });
  add('thrusters', `Azimuth thruster, optimised nozzle and seals, ${kw} kW`, { power_kw: kw, bp_t_per_kw: 0.0164, mass_t: round(kw / 98, 1), quality_rating: 4.5, warranty_years: 3, co2_kg_per_op_hour: 0.8, catalogue_price_sgd: kw * 372 });
}
for (const kwh of [5200, 6000, 6800, 7600, 8400, 9400]) {
  const n = kwh.toLocaleString('en-US');
  add('battery', `LFP bank, air-cooled, ${n} kWh, 750 V`, { capacity_kwh: kwh, voltage_v: 750, dod_pct: 82, mass_t: round(kwh * 0.0112, 1), quality_rating: 3.5, warranty_years: 5, co2_kg_per_op_hour: round(kwh * 0.0021, 1), catalogue_price_sgd: kwh * 405 });
  add('battery', `LFP bank, liquid-cooled, ${n} kWh, 1000 V`, { capacity_kwh: kwh, voltage_v: 1000, dod_pct: 88, mass_t: round(kwh * 0.0104, 1), quality_rating: 4.5, warranty_years: 8, co2_kg_per_op_hour: round(kwh * 0.0017, 1), catalogue_price_sgd: kwh * 495 });
  add('battery', `NMC bank, liquid-cooled, ${n} kWh, 1000 V`, { capacity_kwh: kwh, voltage_v: 1000, dod_pct: 80, mass_t: round(kwh * 0.0076, 1), quality_rating: 4, warranty_years: 6, co2_kg_per_op_hour: round(kwh * 0.0029, 1), catalogue_price_sgd: kwh * 590 });
}
for (const kw of [3400, 4200, 5200, 6500]) {
  add('switchboard', `DC switchboard, ${kw} kW, 750 V`, { power_kw: kw, voltage_v: 750, mass_t: round(kw / 900, 1), quality_rating: 3.5, warranty_years: 2, co2_kg_per_op_hour: 0.5, catalogue_price_sgd: 95_000 + kw * 48 });
  add('switchboard', `DC switchboard with solid-state breakers, ${kw} kW, 1000 V`, { power_kw: kw, voltage_v: 1000, mass_t: round(kw / 1150, 1), quality_rating: 4.5, warranty_years: 4, co2_kg_per_op_hour: 0.4, catalogue_price_sgd: 140_000 + kw * 61 });
}
for (const kw of [1500, 2200, 3000, 3800, 4600]) {
  add('charging', `Plug-in shore charger, ${kw} kW, 750 V`, { power_kw: kw, voltage_v: 750, efficiency_pct: 94, mass_t: 1.6, quality_rating: 3.5, warranty_years: 2, co2_kg_per_op_hour: 0.6, catalogue_price_sgd: 90_000 + kw * 138 });
  add('charging', `Auto-connect shore charger, ${kw} kW, 1000 V`, { power_kw: kw, voltage_v: 1000, efficiency_pct: 96.5, mass_t: 2.3, quality_rating: 4.5, warranty_years: 3, co2_kg_per_op_hour: 0.5, catalogue_price_sgd: 180_000 + kw * 172 });
}
([[300, 3, 3.4, 4.1], [450, 3.5, 4.6, 5.8], [600, 4, 5.9, 7], [450, 4.5, 4.9, 3.2]] as number[][]).forEach(([kw, q, m, co2], i) =>
  add('generator', `${i === 3 ? 'HVO-ready' : 'Marine diesel'} generator set, ${kw} kW`, { power_kw: kw, mass_t: m, features: i === 3 ? 'generator;hvo' : 'generator', quality_rating: q, warranty_years: 2, co2_kg_per_op_hour: co2, catalogue_price_sgd: kw * (i === 3 ? 640 : 470) }));

([
  ['Hydraulic aft towing winch, single drum, 120 t brake', 'aft_winch', 13.5, 3, 1, 345_000, 2.4],
  ['Hydraulic aft towing winch, double drum, 150 t brake', 'aft_winch', 17.8, 3.5, 2, 455_000, 2.6],
  ['Electric aft towing winch, single drum, 150 t brake', 'aft_winch', 12.4, 4, 2, 520_000, 1.1],
  ['Electric aft winch, render-recovery, 180 t brake', 'aft_winch;render_recovery', 14.2, 4.5, 3, 745_000, 0.9],
  ['Electric aft winch, double drum, render-recovery, 200 t brake', 'aft_winch;render_recovery', 18.6, 4.5, 4, 910_000, 1],
  ['Forward escort winch, single drum, 150 t brake', 'fwd_winch', 12.9, 4, 2, 490_000, 1.2],
  ['Compact hydraulic aft winch, 90 t brake', 'aft_winch', 10.1, 2.5, 1, 270_000, 2.9],
] as [string, string, number, number, number, number, number][]).forEach(([n, features, mass_t, quality_rating, warranty_years, p, c]) => add('winch', n, { brake_t: Number(n.match(/(\d+) t brake/)![1]), features, mass_t, quality_rating, warranty_years, catalogue_price_sgd: p, co2_kg_per_op_hour: c }));
([
  ['Single monitor set, 600 m3/h (below FiFi 1)', 'fifi_half', 2.2, 3, 1, 140_000, 0.7],
  ['FiFi 1 set, 2 x 1,200 m3/h, engine-room pumps', 'fifi1', 5.6, 3.5, 2, 365_000, 1.5],
  ['FiFi 1 set, 2 x 1,200 m3/h, electric pumps', 'fifi1', 4.8, 4, 2, 440_000, 0.8],
  ['FiFi 1 set with water-spray curtain, electric pumps', 'fifi1;water_spray', 5.9, 4.5, 3, 560_000, 0.9],
  ['FiFi 1 set, 2 x 1,500 m3/h, remote-controlled', 'fifi1', 5.3, 4.5, 3, 615_000, 0.8],
] as [string, string, number, number, number, number, number][]).forEach(([n, features, mass_t, quality_rating, warranty_years, p, c]) => add('firefighting', n, { features, mass_t, quality_rating, warranty_years, catalogue_price_sgd: p, co2_kg_per_op_hour: c }));
([
  ['Tyre fenders and bollards only', 'fenders', 6.8, 2.5, 1, 78_000, 0.6],
  ['Extruded rubber fenders, bow staple, bollards', 'fenders;bow_staple', 8.4, 3.5, 2, 165_000, 0.5],
  ['Cylindrical bow fender, bow staple, side D-fenders', 'fenders;bow_staple', 9.2, 4, 3, 215_000, 0.5],
  ['Foam-core fenders, stainless bow staple, tow hook', 'fenders;bow_staple;tow_hook', 7.1, 4.5, 4, 298_000, 0.4],
  ['Recycled-rubber fenders, bow staple, bollards', 'fenders;bow_staple', 8.9, 3.5, 2, 178_000, 0.2],
] as [string, string, number, number, number, number, number][]).forEach(([n, features, mass_t, quality_rating, warranty_years, p, c]) => add('deckgear', n, { features, mass_t, quality_rating, warranty_years, catalogue_price_sgd: p, co2_kg_per_op_hour: c }));
([
  ['Standard wheelhouse, 270-degree view, 4 berths', 'crew_4', 17, 3, 1, 395_000, 1.2],
  ['All-round wheelhouse, 360-degree view, 4 berths', 'view_360;crew_4', 18.2, 3.5, 2, 485_000, 1.2],
  ['All-round aluminium wheelhouse, 360-degree view, 4 berths', 'view_360;crew_4', 12.6, 4.5, 3, 640_000, 1],
  ['All-round wheelhouse, 360-degree view, 6 berths', 'view_360;crew_6', 22.4, 4, 2, 615_000, 1.5],
  ['Day-boat wheelhouse, 360-degree view, 2 berths', 'view_360;crew_2', 13.8, 3.5, 2, 420_000, 0.9],
] as [string, string, number, number, number, number, number][]).forEach(([n, features, mass_t, quality_rating, warranty_years, p, c]) => add('wheelhouse', n, { features, mass_t, quality_rating, warranty_years, catalogue_price_sgd: p, co2_kg_per_op_hour: c }));
([
  ['Basic navigation and alarm system', '', 0.9, 3, 1, 210_000, 0.4],
  ['Integrated bridge with power management', 'power_management', 1.2, 4, 2, 345_000, 0.3],
  ['Integrated bridge, power management, remote diagnostics', 'power_management;remote_diagnostics', 1.3, 4.5, 3, 455_000, 0.3],
  ['Integrated bridge with position-keeping assist', 'power_management;position_keeping', 1.5, 4.5, 3, 590_000, 0.3],
] as [string, string, number, number, number, number, number][]).forEach(([n, features, mass_t, quality_rating, warranty_years, p, c]) => add('control', n, { features, mass_t, quality_rating, warranty_years, catalogue_price_sgd: p, co2_kg_per_op_hour: c }));

const slotIds = slots.map((s) => s.slot_id as string);
const leadBase: Record<string, number> = { hull: 54, propulsion: 30, thrusters: 38, battery: 36, switchboard: 24, charging: 26, generator: 18, winch: 28, firefighting: 20, deckgear: 12, wheelhouse: 22, control: 18 };

// Suppliers: walk the slots so every slot has at least four sources.
const suppliers: Row[] = Array.from({ length: 25 }, (_, i) => {
  const cats = [...new Set([slotIds[i % 12], slotIds[(i * 5 + 3) % 12]])];
  return { supplier_id: `SUP-${String(i + 1).padStart(2, '0')}`, name: `Supplier ${String(i + 1).padStart(2, '0')}`, categories: cats.join(';'), contact_email: `sales${i + 1}@example.com`, quality_rating: round(between(2.8, 4.9), 1), typical_lead_weeks: Math.round(cats.reduce((a, c) => a + leadBase[c], 0) / cats.length * between(0.85, 1.15)), status: i === 8 || i === 18 ? 'suspended' : 'active' };
});

// Purchases over the four years to December 2026.
const end = Date.UTC(2026, 11, 15);
const raw: Row[] = [];
for (const p of parts) {
  const sources = suppliers.filter((s) => String(s.categories).split(';').includes(p.slot_id as string));
  const mine = [...sources].sort(() => rnd() - 0.5).slice(0, int(1, 4));
  const factor = Object.fromEntries(mine.map((s) => [s.supplier_id, between(0.91, 1.14)]));
  const partLead = leadBase[p.slot_id as string] * between(0.75, 1.25);
  const n = p.slot_id === 'hull' ? int(3, 6) : rnd() < 0.1 ? int(0, 2) : int(4, 9);
  for (let i = 0; i < n; i++) {
    const s = pick(mine);
    const daysAgo = int(0, 1460);
    raw.push({ po_id: '', part_id: p.part_id, supplier_id: s.supplier_id, unit_price_sgd: Math.round((Number(p.catalogue_price_sgd) * factor[s.supplier_id as string] * (1 - 0.03 * daysAgo / 365) * between(0.97, 1.03)) / 100) * 100, po_date: new Date(end - daysAgo * 864e5).toISOString().slice(0, 10), lead_weeks_actual: Math.max(3, Math.round(partLead * between(0.85, 1.2))) });
  }
}
const purchases = raw.sort((a, b) => String(a.po_date).localeCompare(String(b.po_date))).map((r, i) => ({ ...r, po_id: `PO-${String(i + 1).padStart(4, '0')}` }));

// Yard inventory: what is physically on hand. ready_weeks covers inspection and preparation.
const inventory: Row[] = [];
const stock = (part_id: string, qty_on_hand: number, location: string, ready_weeks: number) => inventory.push({ part_id, qty_on_hand, location, ready_weeks });
stock('HUL-03', 1, 'Slipway 2 (stock hull, 40% complete)', 30);
for (const p of parts) {
  if (p.slot_id === 'hull' || rnd() > 0.24) continue;
  stock(p.part_id as string, p.slot_id === 'propulsion' || p.slot_id === 'thrusters' ? int(1, 3) : 1, pick(['Warehouse A', 'Warehouse B', 'Batam store']), int(1, 4));
}
// Two parts are out of production and out of stock, so the engine must skip them.
const inStock = new Set(inventory.map((r) => r.part_id));
for (const slot of ['battery', 'thrusters']) parts.filter((p) => p.slot_id === slot && !inStock.has(p.part_id))[2].status = 'discontinued';

// Explicit pairs that do not fit. Voltage, power and battery-mass rules are computed from part specs.
const compatibility: Row[] = [];
const deny = (part_a: string, part_b: string, rule: string, reason: string) => compatibility.push({ part_a, part_b, rule, reason });
const ids = (slot: string, f: (p: Row) => boolean = () => true) => parts.filter((p) => p.slot_id === slot && f(p)).map((p) => p.part_id as string);
for (const t of ids('thrusters', (p) => Number(p.power_kw) >= 2300)) for (const h of ['HUL-01', 'HUL-02']) deny(h, t, 'hull_class', 'Thruster well is too large for this hull');
for (const t of ids('thrusters', (p) => Number(p.power_kw) === 1900)) deny('HUL-01', t, 'hull_class', 'Thruster well is too large for this hull');
for (const w of ids('winch', (p) => Number(p.mass_t) > 17)) for (const h of ['HUL-01', 'HUL-02']) deny(h, w, 'hull_class', 'Winch foundation exceeds the aft deck strength');
for (const w of ids('wheelhouse', (p) => String(p.features).includes('crew_6'))) for (const h of ['HUL-01', 'HUL-02', 'HUL-03']) deny(h, w, 'hull_class', 'Six-berth deckhouse does not fit this hull');
for (const f of ids('firefighting', (p) => String(p.name).includes('engine-room'))) for (const m of ids('propulsion', (p) => p.voltage_v === 1000)) deny(m, f, 'mounting', 'Permanent-magnet motor has no pump take-off for engine-room fire pumps');
for (const c of ids('charging', (p) => p.voltage_v === 1000)) deny('CTL-01', c, 'protocol', 'Auto-connect charging needs a power management system');

const itq: Row[] = Array.from({ length: 60 }, (_, i) => {
  const po = pick(purchases) as Row;
  const p = parts.find((x) => x.part_id === po.part_id)!;
  return { itq_id: `ITQ-${String(i + 1).padStart(3, '0')}`, part_ids: po.part_id, spec_text: `Supply of ${p.name}`, created_at: new Date(Date.parse(String(po.po_date)) - int(14, 60) * 864e5).toISOString().slice(0, 10), awarded_supplier_id: po.supplier_id };
});

write('slots', slots); write('parts', parts); write('hulls', hulls); write('compatibility', compatibility);
write('suppliers', suppliers); write('purchases', purchases); write('inventory', inventory); write('itq_history', itq);
