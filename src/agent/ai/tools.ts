// The tools the AI can call. Each one runs the same engine the buttons use and returns ready-to-quote text.
import { z } from 'zod';
import { describeBuild, describeChange } from '../chat';
import { SLOT_ORDER } from '../../data/catalogue';
import { EQUIPMENT, evaluate, money, partsOf, sgd } from '../../engine/evaluate';
import { draftItqs } from '../../engine/itq';
import { listOptions, optimiseSlot, type Objective } from '../../engine/select';
import type { BuildResult, Catalogue, Design, EquipmentId, Part, PresetName, Requirements, SlotId } from '../../engine/types';

/** The design being worked on. Tools change it; the page redraws from it after each call. */
export interface Session {
  cat: Catalogue; req: Requirements; design: Design; preset: PresetName | null; result: BuildResult | null; openItq: boolean;
  build: (req: Requirements) => Promise<BuildResult>;
}

const slot = z.enum(SLOT_ORDER as [SlotId, ...SlotId[]]);
const preset = z.enum(['Budget', 'Balanced', 'Performance']);
const LIMITS = { bollard_pull_t: 'bollardPull', speed_kn: 'speed', endurance_h: 'endurance', average_load_pct: 'loadPct', charge_time_h: 'chargeTime', length_min_m: 'lengthMin', length_max_m: 'lengthMax', crew: 'crew', winch_brake_t: 'winchBrake', budget_sgd: 'budget' } as const;
const OBJECTIVES = { lower_cost: 'cheaper', shorter_lead_time: 'faster', lower_emissions: 'greener', higher_quality: 'better', more_bollard_pull: 'stronger', more_endurance: 'longer', more_speed: 'quicker_speed', shorter_charge_time: 'charge' } as const satisfies Record<string, Objective>;
const equipment = z.enum(Object.keys(EQUIPMENT) as [EquipmentId, ...EquipmentId[]]);

const supply = (p: Part) => (p.source === 'stock' ? `in yard at ${p.stock!.location}, ready in ${p.lead} weeks` : p.source === 'supplier' ? `to order, ${p.lead} weeks` : 'not available');
const price = (p: Part) => `${sgd(p.cost.median)} each${p.qty > 1 ? `, ${p.qty} needed, ${sgd(p.cost.median * p.qty)} in total` : ''}`;
const slotName = (s: Session, id: SlotId) => s.cat.slots.find((x) => x.id === id)!.name;

export function describeDesign(s: Session): string {
  const ev = evaluate(s.cat, s.design, s.req), t = ev.totals, bad = ev.checks.filter((c) => !c.ok);
  return [
    `Current design: ${s.preset ? `the ${s.preset} preset` : 'edited by hand'}. ${ev.feasible ? 'Meets every hard requirement.' : 'Does not meet every hard requirement.'}`,
    `Median cost ${money(t.cost)} (range ${money(t.costLow)} to ${money(t.costHigh)}). Longest lead time ${t.lead} weeks, excluding yard assembly. Emissions ${Math.round(t.co2)} kg CO2/h. Quality ${t.quality.toFixed(1)} of 5. Shortest warranty ${t.warranty} years.`,
    'Checks:', ...ev.checks.map((c) => `- ${c.label}: ${c.value}, required ${c.required} (${c.level === 'hard' ? 'must' : 'target'}), ${c.ok ? 'met' : 'NOT met'}`),
    'Parts:', ...partsOf(s.cat, s.design).map((p) => `- ${p.slot}: ${p.name} [${p.id}], ${price(p)}, ${supply(p)}`),
    ...(bad.length ? [`Problems: ${bad.map((c) => c.reason ?? c.label).join('; ')}.`] : []),
    ...(s.result ? [`Presets: ${s.result.presets.map((p) => { const e = evaluate(s.cat, p.design, s.req); return `${p.name} ${money(e.totals.cost)}, ${e.totals.lead} weeks, ${e.feasible ? 'feasible' : 'not feasible'}`; }).join('; ')}.`] : []),
    ...(s.req.unchecked.length ? [`Client statements no tool can check: ${s.req.unchecked.map((u) => `"${u}"`).join('; ')}`] : []),
  ].join('\n');
}

const fit = (s: Session, next: Design) => { const text = describeChange(s.cat, s.design, next, s.req); s.design = next; s.preset = null; return text; };
class ToolError extends Error {}
const partOf = (s: Session, id: string) => { const p = s.cat.byId.get(id); if (!p) throw new ToolError(`There is no part ${id}. Use list_slot_options to see valid part ids.`); return p; };

interface Tool<T extends z.ZodType = z.ZodType> { name: string; label: string; description: string; input: T; run: (s: Session, input: z.infer<T>) => string | Promise<string> }
const tool = <T extends z.ZodType>(t: Tool<T>) => t as unknown as Tool;

export const TOOLS: Tool[] = [
  tool({ name: 'get_design', label: 'Reading the design', description: 'The current design: every fitted part with price and lead time, all metrics, and each requirement check. Also compares the three presets.', input: z.strictObject({}), run: describeDesign }),
  tool({
    name: 'list_slot_options', label: 'Comparing options', description: 'Every part for one slot, with price, availability and what changes in the whole design if it is fitted. Use it to compare alternatives or find a part id.', input: z.strictObject({ slot }),
    run: (s, { slot }) => [`${slotName(s, slot)} options:`, ...listOptions(s.cat, s.design, slot, s.req).map((o) => `- ${o.part.name} [${o.part.id}], ${price(o.part)}, ${supply(o.part)}. ${o.current ? 'Fitted now.' : o.blocked ? `Cannot be fitted: ${o.blocked}.` : describeChange(s.cat, s.design, { ...s.design, [slot]: o.part.id }, s.req)}`)].join('\n'),
  }),
  tool({
    name: 'swap_part', label: 'Swapping a part', description: 'Fits a named part in a slot, or empties the slot when part_id is null. Changes the design on screen. Returns what changed and any requirement it breaks.', input: z.strictObject({ slot, part_id: z.string().nullable() }),
    run: (s, { slot, part_id }) => {
      if (part_id === null) {
        if (!s.design[slot]) return `Nothing is fitted in ${slotName(s, slot)}.`;
        if (evaluate(s.cat, { ...s.design, [slot]: undefined }, s.req).missing.includes(slot)) throw new ToolError(`${slotName(s, slot)} is required, so it was left in. If the client no longer needs it, remove it with update_requirements first.`);
        return `Removed. ${fit(s, { ...s.design, [slot]: undefined })}`;
      }
      const p = partOf(s, part_id), o = listOptions(s.cat, s.design, slot, s.req).find((x) => x.part.id === part_id);
      if (!o) throw new ToolError(`${p.name} belongs in ${p.slot}, not ${slot}.`);
      if (o.blocked) throw new ToolError(`${p.name} cannot be fitted: ${o.blocked}.`);
      return `Fitted ${p.name}, ${price(p)}, ${supply(p)}. ${fit(s, { ...s.design, [slot]: part_id })}`;
    },
  }),
  tool({
    name: 'optimise_slot', label: 'Finding a better part', description: 'Finds and fits the best part in one slot for an objective without breaking any requirement that is met now. Use keep to hold extra minimums for this swap only, such as endurance of 6 h. Changes the design on screen; if nothing is better, the design stays as it is.',
    input: z.strictObject({ slot, objective: z.enum(Object.keys(OBJECTIVES) as [keyof typeof OBJECTIVES, ...(keyof typeof OBJECTIVES)[]]), keep: z.array(z.object({ metric: z.enum(['endurance_h', 'bollard_pull_t', 'speed_kn']), at_least: z.number() })).default([]) }),
    run: (s, { slot, objective, keep }) => {
      const held = { ...s.req };
      for (const k of keep) { const f = LIMITS[k.metric]; held[f] = { ...held[f], value: Math.max(k.at_least, held[f].value ?? 0), level: 'hard' }; }
      const p = optimiseSlot(s.cat, s.design, slot, OBJECTIVES[objective], held);
      return p ? `Fitted ${p.name} [${p.id}], ${price(p)}, ${supply(p)}. ${fit(s, { ...s.design, [slot]: p.id })}` : `No available part in ${slotName(s, slot)} improves on that without breaking a requirement that is met now. The current part stays.`;
    },
  }),
  tool({ name: 'select_preset', label: 'Switching design', description: 'Shows the Budget, Balanced or Performance design on screen, replacing any hand edits.', input: z.strictObject({ preset }), run: (s, { preset }) => { const p = s.result?.presets.find((x) => x.name === preset); if (!p) throw new ToolError('No presets have been built.'); s.design = p.design; s.preset = preset; return describeDesign(s); } }),
  tool({
    name: 'update_requirements', label: 'Redesigning', description: 'Changes the client requirements and rebuilds all three designs from available parts, replacing any hand edits. Use it only when the user asks to change a requirement, budget, delivery date, must-have item or priority. Send only what changes and leave out the rest. A limit value of null removes that limit. Weights are percentages that add up to 100. If nothing fits, the result says which single limit to relax.',
    input: z.strictObject({
      limits: z.array(z.object({ field: z.enum(Object.keys(LIMITS) as [keyof typeof LIMITS, ...(keyof typeof LIMITS)[]]), value: z.number().nullable(), level: z.enum(['must', 'target']) })).default([]),
      add_equipment: z.array(equipment).default([]), remove_equipment: z.array(equipment).default([]), propulsion: z.enum(['electric', 'hybrid']).nullable().default(null), delivery_by: z.string().nullable().default(null).describe('YYYY-MM-DD'),
      weights: z.object({ cost: z.number(), lead: z.number(), performance: z.number(), quality: z.number(), emissions: z.number() }).nullable().default(null),
    }),
    run: async (s, c) => {
      const next = { ...s.req }, set = { candidates: undefined, note: undefined, edited: true, source: 'Set in the console' };
      if (!c.limits.length && !c.add_equipment.length && !c.remove_equipment.length && !c.propulsion && c.delivery_by === null && !c.weights) throw new ToolError('Nothing to change was given.');
      for (const l of c.limits) { if (l.value !== null && !(l.value > 0)) throw new ToolError(`${l.field} must be above zero.`); const f = LIMITS[l.field]; next[f] = { ...next[f], ...set, value: l.value, level: l.level === 'must' ? 'hard' : 'target' }; }
      if (c.add_equipment.length || c.remove_equipment.length) next.equipment = { ...next.equipment, edited: true, value: [...new Set([...(next.equipment.value ?? []), ...c.add_equipment])].filter((e) => !c.remove_equipment.includes(e)) };
      if (c.propulsion) next.propulsion = { ...next.propulsion, ...set, value: c.propulsion };
      if (c.delivery_by !== null) { if (!/^\d{4}-\d\d-\d\d$/.test(c.delivery_by) || Number.isNaN(Date.parse(c.delivery_by))) throw new ToolError('delivery_by must be a date such as 2028-06-30.'); next.deliveryBy = { ...next.deliveryBy, ...set, value: c.delivery_by }; }
      if (c.weights) { const w = c.weights, sum = Object.values(w).reduce((a, b) => a + b, 0); if (Math.abs(sum - 100) > 0.5 || Object.values(w).some((v) => v < 0)) throw new ToolError(`Weights must add up to 100; these add up to ${sum}.`); next.weights = { ...next.weights, ...set, value: { cost: w.cost / 100, lead: w.lead / 100, performance: w.performance / 100, quality: w.quality / 100, emissions: w.emissions / 100 } }; }
      const result = await s.build(next), p = result.presets.find((x) => x.name === (s.preset ?? 'Balanced')) ?? result.presets[0];
      s.req = next; s.result = result; s.design = p?.design ?? {}; s.preset = p?.name ?? null;
      return p ? `${describeBuild(result, p.name)}\n${describeDesign(s)}` : 'No combination of available parts fits together.';
    },
  }),
  tool({
    name: 'cost_history', label: 'Checking purchase history', description: 'Past purchases of one part: price range, dates, suppliers, their ratings and actual lead times.', input: z.strictObject({ part_id: z.string() }),
    run: (s, { part_id }) => {
      const p = partOf(s, part_id), bought = s.cat.purchases.filter((b) => b.partId === part_id).sort((a, b) => b.date.localeCompare(a.date));
      return [`${p.name} [${p.id}]: ${p.cost.fromCatalogue ? `catalogue price ${sgd(p.cost.median)} each, because it has only ${bought.length} past purchases` : `${sgd(p.cost.low)} to ${sgd(p.cost.high)} each, median ${sgd(p.cost.median)}, from ${bought.length} past purchases`}. Now ${supply(p)}.`,
        `Active suppliers: ${p.suppliers.map((x) => `${x.name} (quality ${x.quality.toFixed(1)} of 5)`).join('; ') || 'none'}.`,
        ...(bought.length ? ['Latest purchases:'] : []), ...bought.slice(0, 10).map((b) => `- ${b.date}, ${sgd(b.price)} each, ${s.cat.suppliers.find((x) => x.id === b.supplierId)!.name}, delivered in ${b.leadWeeks} weeks`)].join('\n');
    },
  }),
  tool({ name: 'run_virtual_tests', label: 'Running the tests', description: 'Bollard pull, speed, endurance and charging tests on the current design, with the formula and inputs behind each.', input: z.strictObject({}), run: (s) => evaluate(s.cat, s.design, s.req).tests.map((t) => `- ${t.label}: ${t.value}, required ${t.required}, ${t.pass === null ? 'no limit' : t.pass ? 'pass' : 'FAIL'}. ${t.formula}; ${t.inputs}`).join('\n') }),
  tool({
    name: 'draft_itqs', label: 'Drafting ITQs', description: 'Drafts one invitation to quote per supplier for the current design and opens the drafts for the user to review. It cannot send them.', input: z.strictObject({}),
    run: (s) => { const { drafts, fromStock } = draftItqs(s.cat, s.design, s.req); s.openItq = true; return `${drafts.length} drafts are ready to review and download. Nothing was sent.\n${drafts.map((d) => `- ${d.supplier.name}: ${d.parts.map((p) => p.name).join('; ')}`).join('\n')}\nNo quote needed, already in the yard: ${fromStock.map((p) => p.name).join('; ') || 'none'}.`; },
  }),
];

/** Validates and runs one call. Errors go back to the AI as text so it can correct itself. */
export async function runTool(s: Session, name: string, input: unknown): Promise<{ text: string; error: boolean }> {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) return { text: `There is no tool called ${name}.`, error: true };
  const parsed = t.input.safeParse(input);
  if (!parsed.success) return { text: `Invalid input: ${z.prettifyError(parsed.error)}`, error: true };
  try { return { text: await t.run(s, parsed.data), error: false }; } catch (e) { return { text: (e as Error).message, error: true }; }
}
