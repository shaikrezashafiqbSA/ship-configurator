import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCatalogue, DataError, SAMPLE, SLOT_ORDER } from '../src/data/catalogue';
import { berths, conflict, evaluate, EQUIPMENT, partsOf, totalsOf } from '../src/engine/evaluate';
import { buildPresets, listOptions, optimiseSlot } from '../src/engine/select';
import { draftItqs } from '../src/engine/itq';
import { runCommand } from '../src/agent/chat';
import { parseSpec } from '../src/agent/parser';
import type { Requirements } from '../src/engine/types';

const now = new Date();
const cat = buildCatalogue(SAMPLE);
const brief = parseSpec(readFileSync('specs/client_rfq_selat_harbour_tug.md', 'utf8'), now);
const email = parseSpec(readFileSync('specs/client_email_kepulauan_tug.txt', 'utf8'), now);
const built = buildPresets(cat, brief);
const balanced = built.presets[1].design;

describe('formulas on known inputs', () => {
  const p = (id: string) => cat.byId.get(id)!;
  const parts = [p('HUL-03'), p('MOT-06'), p('THR-05'), p('BAT-11'), p('CHG-08')];
  const t = totalsOf(parts, 30);
  it('matches hand-worked values', () => {
    // 2 x 1650 kW, 0.0157 t/kW, 7600 kWh at 88%, 96% drive efficiency, 45 kW hotel, 3800 kW charger at 96.5%
    expect(t.installedKw).toBe(3300);
    expect(t.bollardPull).toBeCloseTo(51.81, 2);
    expect(t.endurance).toBeCloseTo(6688 / (990 / 0.96 + 45), 6);
    expect(t.charge).toBeCloseTo(6688 / (3800 * 0.965), 6);
    const disp = 425 + parts.reduce((a, x) => a + x.mass * x.qty, 0);
    expect(t.speed).toBeCloseTo((3300 * 43 / disp ** (2 / 3)) ** (1 / 3), 6);
  });
});

describe('presets', () => {
  it.each([['RFQ', brief], ['email', email]] as [string, Requirements][])('%s: three presets meet every hard requirement', (_, req) => {
    const b = buildPresets(cat, req);
    expect(b.presets.map((x) => x.name)).toEqual(['Budget', 'Balanced', 'Performance']);
    for (const x of b.presets) {
      const parts = partsOf(cat, x.design), t = totalsOf(parts, req.loadPct.value ?? 30);
      expect(x.evaluation.feasible).toBe(true);
      // Re-check from the parts, without relying on the engine's own checks.
      expect(t.bollardPull).toBeGreaterThanOrEqual(req.bollardPull.value!);
      expect(t.endurance).toBeGreaterThanOrEqual(req.endurance.value!);
      if (req.budget.value) expect(t.cost).toBeLessThanOrEqual(req.budget.value);
      for (const e of req.equipment.value!) expect(parts.some((q) => q.features.includes(EQUIPMENT[e].feature))).toBe(true);
      expect(berths(parts.find((q) => q.slot === 'wheelhouse')!)).toBeGreaterThanOrEqual(req.crew.value!);
      expect(parts.every((q) => q.source !== 'none')).toBe(true);
      expect(parts.find((q) => q.slot === 'winch')!.brakeT).toBeGreaterThanOrEqual(req.winchBrake.value ?? 0);
      for (const a of parts) for (const b2 of parts) if (a !== b2) expect(conflict(cat, a, b2)).toBeNull();
    }
    expect(b.ms).toBeLessThan(30000);
  });
  it('orders the presets sensibly', () => {
    const [b, m, p] = built.presets.map((x) => x.evaluation.totals);
    expect(b.cost).toBeLessThanOrEqual(m.cost);
    expect(p.bollardPull).toBeGreaterThanOrEqual(m.bollardPull);
  });
});

describe('procurement data drives the design', () => {
  it('skips discontinued parts with no stock', () => {
    const gone = cat.parts.filter((p) => p.source === 'none').map((p) => p.id);
    expect(gone.length).toBeGreaterThan(0);
    expect(listOptions(cat, balanced, 'battery', brief).filter((o) => gone.includes(o.part.id)).every((o) => o.blocked)).toBe(true);
  });
  it('picks a different battery when the chosen one is no longer available', () => {
    const id = balanced.battery!;
    const tables = { ...SAMPLE, parts: SAMPLE.parts.split('\n').map((l) => (l.startsWith(id + ',') ? l.replace(/active$/, 'discontinued') : l)).join('\n'), inventory: SAMPLE.inventory.split('\n').filter((l) => !l.startsWith(id + ',')).join('\n') };
    const r = buildPresets(buildCatalogue(tables), brief);
    expect(r.presets.every((p) => p.design.battery !== id)).toBe(true);
  });
  it('counts stock only when the full quantity is on hand', () => {
    for (const p of cat.parts) if (p.source === 'stock') expect(p.stock!.qty).toBeGreaterThanOrEqual(p.qty);
  });
  it('uses the catalogue price below three purchases', () => {
    const few = cat.parts.filter((p) => p.cost.purchases < 3);
    expect(few.length).toBeGreaterThan(0);
    for (const p of few) expect(p.cost).toMatchObject({ fromCatalogue: true, median: p.cataloguePrice });
  });
  it('rejects bad data and names the problem', () => {
    const bad = (t: Partial<typeof SAMPLE>) => { try { buildCatalogue({ ...SAMPLE, ...t }); } catch (e) { return (e as DataError).problems.join('\n'); } return ''; };
    expect(bad({ inventory: 'part_id,qty\nBAT-01,1' })).toContain('inventory.csv is missing columns: qty_on_hand');
    expect(bad({ purchases: SAMPLE.purchases.replace(/,\d+,(20\d\d)/, ',abc,$1') })).toContain('expected a number');
  });
});

describe('edits', () => {
  it('every slot lists options and the evaluation matches a fresh one', () => {
    for (const s of SLOT_ORDER) for (const o of listOptions(cat, balanced, s, brief)) expect(o.evaluation.totals).toEqual(evaluate(cat, { ...balanced, [s]: o.part.id }, brief).totals);
  });
  it('optimiseSlot keeps passing checks passing', () => {
    for (const s of SLOT_ORDER) for (const g of ['cheaper', 'faster', 'better', 'greener'] as const) {
      const p = optimiseSlot(cat, balanced, s, g, brief);
      if (p) expect(evaluate(cat, { ...balanced, [s]: p.id }, brief).feasible).toBe(true);
    }
  });
  it('"cheaper battery, keep 4 hours endurance" holds the stated number', () => {
    const relaxed = { ...brief, endurance: { ...brief.endurance, value: 4 } };
    const r = runCommand(cat, balanced, relaxed, 'cheaper battery, keep 4 hours endurance');
    const a = evaluate(cat, balanced, relaxed).totals, b = evaluate(cat, r.design!, relaxed).totals;
    expect(b.cost).toBeLessThan(a.cost); expect(b.endurance).toBeGreaterThanOrEqual(4);
    expect(r.reply).toContain(Math.round(a.cost - b.cost).toLocaleString('en-US'));
  });
  it('refuses to send ITQs, adds a generator, changes budget and weights', () => {
    expect(runCommand(cat, balanced, brief, 'send the ITQs now')).toMatchObject({ action: 'itq' });
    expect(runCommand(cat, balanced, brief, 'add a backup generator').design!.generator).toMatch(/^GEN/);
    expect(runCommand(cat, balanced, brief, 'set budget to 12 million').requirements!.budget.value).toBe(12e6);
    expect(runCommand(cat, balanced, brief, 'prioritise emissions').requirements!.weights.value!.emissions).toBe(0.4);
    expect(runCommand(cat, balanced, brief, 'remove the winch').design).toBeUndefined();
    expect(runCommand(cat, balanced, brief, 'tell me a joke').reply).toContain('did not understand');
  });
});

it('ITQ drafts cover every part that is not in stock, and only those', () => {
  const { drafts, fromStock } = draftItqs(cat, balanced, brief);
  const quoted = new Set(drafts.flatMap((d) => d.parts.map((p) => p.id)));
  for (const p of partsOf(cat, balanced)) expect(quoted.has(p.id)).toBe(!fromStock.includes(p));
  for (const d of drafts) { expect(d.text).toContain('DRAFT, not sent'); expect(d.supplier.active).toBe(true); }
});
