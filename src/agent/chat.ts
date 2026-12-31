// Console commands without an LLM: each request maps to an engine call, and the reply quotes its numbers.
import { listOptions, optimiseSlot, type Objective } from '../engine/select';
import { EQUIPMENT, evaluate, money, partsOf, sgd } from '../engine/evaluate';
import type { Catalogue, Design, BuildResult, EquipmentId, Part, PresetName, Requirements, SlotId, WeightKey, Weights } from '../engine/types';

export interface ChatResult { reply: string; design?: Design; requirements?: Requirements; /** Set when the change needs a full rebuild of the presets. */ rebuild?: boolean; action?: 'itq' }

const SLOT_WORDS: [SlotId, RegExp][] = [
  ['switchboard', /switchboard/i], ['battery', /batter(?:y|ies)|\bbank\b/i], ['propulsion', /motors?|drives?\b/i], ['thrusters', /thrusters?|azimuth/i], ['charging', /charger|shore charging/i],
  ['generator', /generator|genset/i], ['winch', /winch/i], ['firefighting', /fire|fifi|monitor/i], ['deckgear', /fender|deck gear|staple/i], ['wheelhouse', /wheelhouse|bridge|accommodation/i], ['control', /control|navigation/i], ['hull', /hull/i],
];
const OBJECTIVES: [Objective, RegExp][] = [
  ['cheaper', /cheap|less expensive|lower cost|save money|reduce (?:the )?(?:cost|price)/i], ['faster', /faster deliver|quicker deliver|sooner|shorter lead|lead time|faster|quicker|in stock/i],
  ['greener', /green|emission|carbon|co2|cleaner/i], ['stronger', /stronger|more (?:bollard )?pull|more power/i], ['longer', /longer|more endurance|bigger|larger/i], ['charge', /charge (?:faster|quicker|time)|faster charg/i], ['better', /better|higher quality|reliab|best quality|upgrade/i],
];

export function describeChange(cat: Catalogue, before: Design, after: Design, req: Requirements): string {
  const a = evaluate(cat, before, req), b = evaluate(cat, after, req);
  const d = (x: number, y: number, unit: string, digits: number) => { const v = Number((y - x).toFixed(digits)); return v ? `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}${unit}` : null; };
  const cost = b.totals.cost - a.totals.cost;
  const bits = [
    Math.abs(cost) >= 500 && `cost ${cost > 0 ? '+' : '−'}${sgd(Math.abs(cost))}`,
    [d(a.totals.lead, b.totals.lead, ' weeks', 0), 'lead time'], [d(a.totals.bollardPull, b.totals.bollardPull, ' t', 1), 'bollard pull'], [d(a.totals.speed, b.totals.speed, ' kn', 1), 'speed'],
    [d(a.totals.endurance, b.totals.endurance, ' h', 1), 'endurance'], [d(a.totals.charge, b.totals.charge, ' h', 2), 'charge time'], [d(a.totals.co2, b.totals.co2, ' kg CO2/h', 0), 'emissions'],
  ].map((x) => (Array.isArray(x) ? x[0] && `${x[1]} ${x[0]}` : x)).filter(Boolean);
  const broken = b.checks.filter((c) => !c.ok && a.checks.find((x) => x.id === c.id)?.ok !== false);
  const text = bits.join(', ');
  return `${bits.length ? `${text[0].toUpperCase()}${text.slice(1)}.` : 'No change to the headline numbers.'} ${broken.length ? `This breaks: ${broken.map((c) => c.reason ?? c.label).join('; ')}.` : b.feasible ? 'Every hard requirement is still met.' : ''}`.trim();
}

const amount = (s: string) => { const m = s.match(/(\d[\d,]*(?:\.\d+)?)\s*(million|mil|m\b|k\b)?/i); if (!m) return null; const n = Number(m[1].replace(/,/g, '')); return /^m/i.test(m[2] ?? '') || n < 1000 ? n * 1e6 : /^k/i.test(m[2] ?? '') ? n * 1e3 : n; };
export const HELP = 'Try: "cheaper battery, keep 6 hours endurance", "faster delivery on the winch", "set budget to 12 million", "add a backup generator", "prioritise cost", "what does the battery cost?", or "draft the ITQs".';

export function runCommand(cat: Catalogue, design: Design, req: Requirements, input: string): ChatResult {
  const slot = SLOT_WORDS.find(([, re]) => re.test(input.split(/\bkeep(?:ing)?\b/i)[0]))?.[0];
  const slotName = slot && cat.slots.find((s) => s.id === slot)!.name.toLowerCase();
  const swapTo = (next: Design, p: Part): ChatResult => ({ design: next, reply: `Fitted ${p.name}, ${p.source === 'stock' ? `in the yard and ready in ${p.lead} weeks` : `${p.lead} weeks to deliver`}. ${describeChange(cat, design, next, req)}` });

  if (/\b(send|email|issue|order|buy)\b.*\b(itqs?|quotes?|suppliers?|parts?|now|them)\b/i.test(input)) return { reply: 'I can only draft ITQs in this phase. Nothing is sent or ordered. The drafts are open for you to review and download.', action: 'itq' };
  if (/\bitqs?\b|quotation|\bquotes?\b/i.test(input)) return { reply: 'ITQ drafts are ready to review, one per supplier. Nothing is sent.', action: 'itq' };

  if (/budget/i.test(input)) {
    const v = amount(input);
    if (!v) return { reply: 'Tell me the new budget, for example "set budget to 12 million".' };
    const next = { ...req, budget: { ...req.budget, value: v, candidates: undefined, note: undefined, edited: true, source: `Set in the console: "${input}"` } };
    return { requirements: next, rebuild: true, reply: `Budget set to ${money(v)}.` };
  }
  const pr = input.match(/priorit\w*|focus on|weight/i);
  if (pr) {
    const key = ([['cost', /cost|price|cheap/i], ['lead', /lead|deliver|time|schedule/i], ['performance', /perform|pull|speed/i], ['quality', /quality|reliab/i], ['emissions', /emission|green|carbon|environment/i]] as [WeightKey, RegExp][]).find(([, re]) => re.test(input))?.[0];
    if (!key) return { reply: 'Which criterion: cost, lead time, performance, quality or emissions?' };
    const value = { cost: 0.15, lead: 0.15, performance: 0.15, quality: 0.15, emissions: 0.15, [key]: 0.4 } as Weights;
    return { rebuild: true, requirements: { ...req, weights: { ...req.weights, value, note: undefined, edited: true, source: `Set in the console: "${input}"` } }, reply: `Balanced preset now weights ${key === 'lead' ? 'lead time' : key} at 40% and the other four at 15% each.` };
  }

  if (/\b(remove|drop|delete|without)\b/i.test(input) && slot) {
    const next = { ...design, [slot]: undefined };
    if (!design[slot]) return { reply: `There is no ${slotName} fitted.` };
    if (evaluate(cat, next, req).missing.includes(slot)) return { reply: `The ${slotName} is required, so I left it in. Change the requirements card first if the client no longer needs it.` };
    return { design: next, reply: `Removed the ${slotName}. ${describeChange(cat, design, next, req)}` };
  }
  if (/\b(add|include|fit|install|need)\b/i.test(input)) {
    const eq = (Object.keys(EQUIPMENT) as EquipmentId[]).find((e) => e === 'generator' ? /generator|genset/i.test(input) : e === 'fifi1' ? /fire|fifi/i.test(input) : input.toLowerCase().includes(EQUIPMENT[e].label.toLowerCase()) || (e === 'position_keeping' && /position/i.test(input)) || (e === 'render_recovery' && /render/i.test(input)) || (e === 'tow_hook' && /tow hook/i.test(input)));
    if (eq) {
      const s = EQUIPMENT[eq].slot, items = [...new Set([...(req.equipment.value ?? []), eq])];
      const nextReq = { ...req, equipment: { ...req.equipment, value: items, edited: true } };
      const fits = (id?: string) => !!id && cat.byId.get(id)!.features.includes(EQUIPMENT[eq].feature);
      if (fits(design[s])) return { requirements: nextReq, reply: `${EQUIPMENT[eq].label} is already fitted. It is now marked as a must-have.` };
      const options = listOptions(cat, design, s, nextReq).filter((o) => !o.blocked && fits(o.part.id));
      const o = options.find((x) => x.evaluation.feasible) ?? options[0];
      if (!o) return { reply: `No available part provides ${EQUIPMENT[eq].label} and fits this design.` };
      const next = { ...design, [s]: o.part.id };
      return { design: next, requirements: nextReq, reply: `Added ${o.part.name} as a must-have. ${describeChange(cat, design, next, nextReq)}` };
    }
  }

  const objective = OBJECTIVES.find(([, re]) => re.test(input.split(/\bkeep(?:ing)?\b/i)[0]))?.[0];
  if (objective) {
    // "keep 6 h endurance" holds that number for this swap, whatever the card says.
    const keep = input.match(/keep(?:ing)?\b(.*)$/i)?.[1] ?? '';
    const held = { ...req }; const n = Number(keep.match(/\d+(?:\.\d+)?/)?.[0]);
    if (n) for (const [k, re] of [['endurance', /\bh\b|hours?|endurance/i], ['bollardPull', /\bt\b|tonnes?|pull/i], ['speed', /\bkn\b|knots?|speed/i]] as ['endurance' | 'bollardPull' | 'speed', RegExp][]) if (re.test(keep)) { held[k] = { ...req[k], value: n, level: 'hard' }; break; }
    if (slot) {
      const p = optimiseSlot(cat, design, slot, objective, held);
      if (!p) return { reply: `No available ${slotName} improves on that without breaking a requirement that passes today. The current part stays.` };
      return swapTo({ ...design, [slot]: p.id }, p);
    }
    const found = cat.slots.filter((s) => design[s.id]).flatMap((s) => { const p = optimiseSlot(cat, design, s.id, objective, held); return p ? [{ p, next: { ...design, [s.id]: p.id } }] : []; });
    const gain = (d: Design, p: Part) => { const t = evaluate(cat, d, req).totals; return objective === 'cheaper' ? -t.cost : objective === 'faster' ? -t.lead * 100 - p.lead : objective === 'greener' ? -t.co2 : objective === 'stronger' ? t.bollardPull : objective === 'longer' ? t.endurance : objective === 'charge' ? -t.charge : t.quality; };
    const top = found.sort((a, b) => gain(b.next, b.p) - gain(a.next, a.p))[0];
    return top ? swapTo(top.next, top.p) : { reply: 'No single swap improves on that without breaking a requirement that passes today.' };
  }

  if (/what|how much|cost|price|who|supplier|history|lead/i.test(input) && slot) {
    const p = design[slot] ? cat.byId.get(design[slot]!) : undefined;
    if (!p) return { reply: `No ${slotName} is fitted.` };
    const where = p.source === 'stock' ? `It is in stock at ${p.stock!.location}, ready in ${p.lead} weeks.` : `It comes from ${p.suppliers.map((s) => s.name).join(', ')}, typically in ${p.lead} weeks.`;
    return { reply: `${p.name}: ${p.cost.fromCatalogue ? `catalogue price ${sgd(p.cost.median)} each, because it has only ${p.cost.purchases} past purchase${p.cost.purchases === 1 ? '' : 's'}` : `${sgd(p.cost.low)} to ${sgd(p.cost.high)} each, median ${sgd(p.cost.median)}, from ${p.cost.purchases} past purchases`}${p.qty > 1 ? `; this design uses ${p.qty}` : ''}. ${where}` };
  }
  if (/total|summary|how much|cost|price/i.test(input)) {
    const { totals: t } = evaluate(cat, design, req);
    return { reply: `This design has ${partsOf(cat, design).length} parts at a median ${money(t.cost)} (range ${money(t.costLow)} to ${money(t.costHigh)}). The longest lead time is ${t.lead} weeks.` };
  }
  return { reply: `I did not understand that. ${HELP}` };
}

/** Reply once the three presets have been rebuilt for changed requirements. */
export function describeBuild(r: BuildResult, preset: PresetName, first = false): string {
  const p = r.presets.find((x) => x.name === preset);
  if (!p) return 'No combination of available parts fits together.';
  if (p.evaluation.feasible) return `${first ? `Designed three options from available parts. ${preset} costs` : `Rebuilt all three presets. ${preset} is now`} ${money(p.evaluation.totals.cost)} with every hard requirement met.`;
  return `No design meets every hard requirement. ${r.relaxations.length ? `Any one of these would unlock it: ${r.relaxations.map((x) => `${x.label.toLowerCase()} (${x.message})`).join(', ')}.` : 'More than one requirement would have to change.'}`;
}
