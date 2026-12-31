import type { Catalogue, Part, Purchase, Slot, SlotId, Stock, Supplier } from '../engine/types';
import { parseCsv, type CsvRow } from './csv';
import slots from '../../data/sample/slots.csv?raw';
import parts from '../../data/sample/parts.csv?raw';
import hulls from '../../data/sample/hulls.csv?raw';
import compatibility from '../../data/sample/compatibility.csv?raw';
import suppliers from '../../data/sample/suppliers.csv?raw';
import purchases from '../../data/sample/purchases.csv?raw';
import inventory from '../../data/sample/inventory.csv?raw';
import itqHistory from '../../data/sample/itq_history.csv?raw';

export const SAMPLE = { slots, parts, hulls, compatibility, suppliers, purchases, inventory, itq_history: itqHistory };
export type TableName = keyof typeof SAMPLE;
export type Tables = Record<TableName, string>;

const REQUIRED: Record<TableName, string[]> = {
  slots: ['slot_id', 'name', 'qty', 'required_for'],
  parts: ['part_id', 'slot_id', 'name', 'power_kw', 'capacity_kwh', 'voltage_v', 'dod_pct', 'efficiency_pct', 'bp_t_per_kw', 'brake_t', 'mass_t', 'features', 'quality_rating', 'warranty_years', 'co2_kg_per_op_hour', 'catalogue_price_sgd', 'status'],
  hulls: ['hull_id', 'length_m', 'beam_m', 'draft_m', 'displacement_t', 'max_installed_kw', 'admiralty_c', 'max_battery_t'],
  compatibility: ['part_a', 'part_b', 'rule', 'reason'],
  suppliers: ['supplier_id', 'name', 'categories', 'contact_email', 'quality_rating', 'typical_lead_weeks', 'status'],
  purchases: ['po_id', 'part_id', 'supplier_id', 'unit_price_sgd', 'po_date', 'lead_weeks_actual'],
  inventory: ['part_id', 'qty_on_hand', 'location', 'ready_weeks'],
  itq_history: ['itq_id', 'part_ids', 'created_at', 'awarded_supplier_id'],
};
/** Cells that must hold a number in every row. */
const NUMERIC: Partial<Record<TableName, string[]>> = {
  slots: ['qty'], parts: ['mass_t', 'quality_rating', 'warranty_years', 'co2_kg_per_op_hour', 'catalogue_price_sgd'],
  hulls: REQUIRED.hulls.slice(1), suppliers: ['quality_rating', 'typical_lead_weeks'],
  purchases: ['unit_price_sgd', 'lead_weeks_actual'], inventory: ['qty_on_hand', 'ready_weeks'],
};
export const PART_NUMBERS: Partial<Record<SlotId, string[]>> = {
  propulsion: ['power_kw', 'voltage_v', 'efficiency_pct'], thrusters: ['power_kw', 'bp_t_per_kw'],
  winch: ['brake_t'], battery: ['capacity_kwh', 'voltage_v', 'dod_pct'], switchboard: ['power_kw', 'voltage_v'], charging: ['power_kw', 'voltage_v', 'efficiency_pct'],
};
export const SLOT_ORDER: SlotId[] = ['hull', 'propulsion', 'thrusters', 'battery', 'switchboard', 'charging', 'generator', 'winch', 'firefighting', 'deckgear', 'wheelhouse', 'control'];

export const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length === 0 ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const isNum = (v: string) => v !== '' && Number.isFinite(Number(v));

export class DataError extends Error {
  constructor(public problems: string[]) { super(problems.join('\n')); }
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Joins the procurement tables into one catalogue. Throws DataError listing every problem found. */
export function buildCatalogue(tables: Tables): Catalogue {
  const problems: string[] = [];
  const t = {} as Record<TableName, CsvRow[]>;
  for (const name of Object.keys(REQUIRED) as TableName[]) {
    const { columns, rows } = parseCsv(tables[name]);
    const missing = REQUIRED[name].filter((c) => !columns.includes(c));
    if (missing.length) problems.push(`${name}.csv is missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`);
    else rows.forEach((r, i) => {
      const needed = [...(NUMERIC[name] ?? []), ...(name === 'parts' ? PART_NUMBERS[r.slot_id as SlotId] ?? [] : [])];
      for (const c of needed) if (!isNum(r[c])) problems.push(`${name}.csv row ${i + 2}: ${c} is "${r[c]}", expected a number`);
    });
    t[name] = rows;
  }
  if (!problems.length) {
    const partIds = new Set(t.parts.map((r) => r.part_id));
    const supplierIds = new Set(t.suppliers.map((r) => r.supplier_id));
    const hullIds = new Set(t.hulls.map((r) => r.hull_id));
    const slotIds = new Set(t.slots.map((r) => r.slot_id));
    SLOT_ORDER.filter((s) => !slotIds.has(s)).forEach((s) => problems.push(`slots.csv has no row for slot "${s}"`));
    t.parts.forEach((r, i) => {
      if (!SLOT_ORDER.includes(r.slot_id as SlotId)) problems.push(`parts.csv row ${i + 2}: unknown slot "${r.slot_id}"`);
      if (r.slot_id === 'hull' && !hullIds.has(r.part_id)) problems.push(`hulls.csv has no row for hull ${r.part_id}`);
    });
    t.purchases.forEach((r, i) => {
      if (!partIds.has(r.part_id)) problems.push(`purchases.csv row ${i + 2}: unknown part ${r.part_id}`);
      if (!supplierIds.has(r.supplier_id)) problems.push(`purchases.csv row ${i + 2}: unknown supplier ${r.supplier_id}`);
    });
    t.inventory.forEach((r, i) => { if (!partIds.has(r.part_id)) problems.push(`inventory.csv row ${i + 2}: unknown part ${r.part_id}`); });
  }
  if (problems.length) throw new DataError(problems);

  const slotRows: Slot[] = SLOT_ORDER.map((id) => {
    const r = t.slots.find((s) => s.slot_id === id)!;
    return { id, name: r.name, qty: Number(r.qty), required: r.required_for === 'always' };
  });
  const supplierRows: Supplier[] = t.suppliers.map((r) => ({ id: r.supplier_id, name: r.name, categories: r.categories.split(';'), email: r.contact_email, quality: Number(r.quality_rating), typicalLead: Number(r.typical_lead_weeks), active: r.status === 'active' }));
  const supplierById = new Map(supplierRows.map((s) => [s.id, s]));
  const purchaseRows: Purchase[] = t.purchases.map((r) => ({ po: r.po_id, partId: r.part_id, supplierId: r.supplier_id, price: Number(r.unit_price_sgd), date: r.po_date, leadWeeks: Number(r.lead_weeks_actual) }));
  const stock = new Map<string, Stock>(t.inventory.map((r) => [r.part_id, { qty: Number(r.qty_on_hand), location: r.location, readyWeeks: Number(r.ready_weeks) }]));

  const partRows: Part[] = t.parts.map((r) => {
    const slot = slotRows.find((s) => s.id === r.slot_id)!;
    const bought = purchaseRows.filter((p) => p.partId === r.part_id);
    // Past sellers of this part first; a part never bought before is quoted from its category suppliers.
    const sellers = bought.length ? [...new Set(bought.map((p) => p.supplierId))].map((id) => supplierById.get(id)!) : supplierRows.filter((s) => s.categories.includes(slot.id));
    const active = r.status === 'active' ? sellers.filter((s) => s.active) : [];
    const onHand = stock.get(r.part_id);
    const source = onHand && onHand.qty >= slot.qty ? 'stock' : active.length ? 'supplier' : 'none';
    const prices = bought.map((p) => p.price);
    const price = Number(r.catalogue_price_sgd);
    const fromCatalogue = prices.length < 3;
    const leads = bought.filter((p) => active.some((s) => s.id === p.supplierId)).map((p) => p.leadWeeks);
    const h = t.hulls.find((x) => x.hull_id === r.part_id);
    return {
      id: r.part_id, slot: slot.id, name: r.name, qty: slot.qty,
      powerKw: Number(r.power_kw), capacityKwh: Number(r.capacity_kwh), voltage: Number(r.voltage_v), dod: Number(r.dod_pct) / 100, eff: Number(r.efficiency_pct) / 100, bpPerKw: Number(r.bp_t_per_kw), brakeT: Number(r.brake_t),
      mass: Number(r.mass_t), features: r.features ? r.features.split(';') : [], quality: Number(r.quality_rating), warranty: Number(r.warranty_years), co2: Number(r.co2_kg_per_op_hour), cataloguePrice: price,
      hull: h && slot.id === 'hull' ? { length: Number(h.length_m), beam: Number(h.beam_m), draft: Number(h.draft_m), displacement: Number(h.displacement_t), maxKw: Number(h.max_installed_kw), admiraltyC: Number(h.admiralty_c), maxBatteryT: Number(h.max_battery_t) } : undefined,
      cost: fromCatalogue ? { low: price, median: price, high: price, fromCatalogue, purchases: prices.length } : { low: Math.min(...prices), median: median(prices), high: Math.max(...prices), fromCatalogue, purchases: prices.length },
      lead: source === 'stock' ? onHand!.readyWeeks : Math.round(median(leads.length ? leads : active.map((s) => s.typicalLead))),
      source, stock: onHand, suppliers: active,
      supplierQuality: (active.length ? active : sellers).reduce((a, s) => a + s.quality, 0) / Math.max(1, (active.length ? active : sellers).length) || Number(r.quality_rating),
    };
  });
  const bySlot = Object.fromEntries(SLOT_ORDER.map((s) => [s, partRows.filter((p) => p.slot === s)])) as Record<SlotId, Part[]>;
  return {
    slots: slotRows, parts: partRows, byId: new Map(partRows.map((p) => [p.id, p])), bySlot, suppliers: supplierRows, purchases: purchaseRows,
    denied: new Map(t.compatibility.map((r) => [pairKey(r.part_a, r.part_b), { rule: r.rule, reason: r.reason }])),
    counts: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.length])),
  };
}
