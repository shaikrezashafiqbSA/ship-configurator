import { conflict, DEFAULT_LOAD, limitMisses, evaluate, slotNeeded, totalsOf, unmetInSlot, weeksUntil, money, partsOf, type LimitKey } from './evaluate';
import type { BuildResult, Catalogue, Design, Evaluation, Part, Preset, PresetName, Relaxation, Requirements, SlotId, Totals, Weights } from './types';

const CORE: SlotId[] = ['hull', 'propulsion', 'thrusters', 'battery', 'switchboard', 'charging'];
const REST: SlotId[] = ['generator', 'winch', 'firefighting', 'deckgear', 'wheelhouse', 'control'];
export const EQUAL_WEIGHTS: Weights = { cost: 0.2, lead: 0.2, performance: 0.2, quality: 0.2, emissions: 0.2 };
export const presetWeights = (req: Requirements): Record<PresetName, Weights> => ({
  Budget: { cost: 0.7, lead: 0.1, performance: 0.05, quality: 0.1, emissions: 0.05 },
  Balanced: req.weights.value ?? EQUAL_WEIGHTS,
  Performance: { cost: 0.05, lead: 0.05, performance: 0.7, quality: 0.15, emissions: 0.05 },
});

const AXES = ['cost', 'lead', 'bollardPull', 'speed', 'endurance', 'charge', 'quality', 'co2'] as const;
const LOWER_IS_BETTER = new Set<string>(['cost', 'lead', 'charge', 'co2']);
type Range = Record<(typeof AXES)[number], [number, number]>;

export function scores(t: Totals, r: Range): Weights {
  const n = (k: (typeof AXES)[number]) => {
    const [lo, hi] = r[k];
    if (hi - lo < 1e-9) return 100;
    const x = Math.min(1, Math.max(0, (t[k] - lo) / (hi - lo)));
    return 100 * (LOWER_IS_BETTER.has(k) ? 1 - x : x);
  };
  return { cost: n('cost'), lead: n('lead'), performance: (n('bollardPull') + n('speed') + n('endurance') + n('charge')) / 4, quality: n('quality'), emissions: n('co2') };
}
const weigh = (s: Weights, w: Weights) => s.cost * w.cost + s.lead * w.lead + s.performance * w.performance + s.quality * w.quality + s.emissions * w.emissions;

/** Every mutually compatible combination of parts for the given slots. */
function combinations(cat: Catalogue, lists: Part[][]): Part[][] {
  const fits = new Map<string, boolean>();
  const ok = (a: Part, b: Part) => {
    const k = a.id + b.id;
    let v = fits.get(k);
    if (v === undefined) fits.set(k, (v = !conflict(cat, a, b)));
    return v;
  };
  let acc: Part[][] = [[]];
  for (const list of lists) {
    const next: Part[][] = [];
    for (const combo of acc) for (const p of list) if (combo.every((c) => ok(c, p))) next.push([...combo, p]);
    acc = next;
  }
  return acc;
}

interface Space { cores: Part[][]; bundles: Part[][] }
/** Part combinations that fit together. Numeric limits do not affect this, so one space serves every relaxation. */
function enumerate(cat: Catalogue, req: Requirements): Space {
  const options = (slot: SlotId) => {
    if (!slotNeeded(cat, slot, req)) return null;
    const open = cat.bySlot[slot].filter((p) => p.source !== 'none');
    const met = open.filter((p) => !unmetInSlot(p, req).length);
    return met.length ? met : open;
  };
  return { cores: combinations(cat, CORE.map((s) => options(s)!)), bundles: combinations(cat, REST.map(options).filter((o): o is Part[] => o !== null)) };
}

interface Candidate { parts: Part[]; totals: Totals; hard: number; target: number }

function search(cat: Catalogue, req: Requirements, { cores, bundles }: Space, only?: PresetName): { best: Record<PresetName, { c: Candidate; score: number }> | null; searched: number } {
  const load = req.loadPct.value ?? DEFAULT_LOAD;
  const weeks = req.deliveryBy.value ? weeksUntil(req.deliveryBy.value) : null;
  if (!cores.length || !bundles.length) return { best: null, searched: 0 };

  let searched = 0;
  const assess = (parts: Part[]): Candidate => {
    searched++;
    const totals = totalsOf(parts, load), miss = limitMisses(totals, parts[0], req, weeks);
    let hard = 0, target = 0;
    // Counting each miss as 1 plus its size keeps "one requirement broken" ahead of "two slightly broken".
    for (const k in miss) { const m = miss[k as LimitKey]; if (m > 0) { if (req[k as LimitKey].level === 'hard') hard += 1 + m; else target += 1 + m; } }
    return { parts, totals, hard, target };
  };
  // Part ids each part rules out, so a bundle check is a set lookup rather than a pair-by-pair search.
  const rulesOut = new Map<string, string[]>();
  for (const key of cat.denied.keys()) { const [a, b] = key.split('|'); rulesOut.set(a, [...(rulesOut.get(a) ?? []), b]); rulesOut.set(b, [...(rulesOut.get(b) ?? []), a]); }
  const blockedBy = (core: Part[]) => new Set(core.flatMap((p) => rulesOut.get(p.id) ?? []));
  const fits = (blocked: Set<string>, extra: Part[]) => blocked.size === 0 || extra.every((p) => !blocked.has(p.id));

  // Stage 1: rate each core with the cheapest and the fastest set of remaining parts that fits it.
  const sum = (b: Part[]) => b.reduce((a, p) => a + p.cost.median * p.qty, 0), slowest = (b: Part[]) => Math.max(0, ...b.map((p) => p.lead));
  const byCost = [...bundles].sort((a, b) => sum(a) - sum(b)), byLead = [...bundles].sort((a, b) => slowest(a) - slowest(b) || sum(a) - sum(b));
  const stage1: { core: Part[]; c: Candidate }[] = [];
  for (const core of cores) {
    const blocked = blockedBy(core);
    for (const order of [byCost, byLead]) {
      const extra = order.find((b) => fits(blocked, b));
      if (extra) stage1.push({ core, c: assess([...core, ...extra]) });
    }
  }
  if (!stage1.length) return { best: null, searched };

  // Score ranges come from the designs that break the fewest hard requirements.
  const least = stage1.reduce((m, x) => Math.min(m, x.c.hard), Infinity);
  const range = Object.fromEntries(AXES.map((k) => [k, [Infinity, -Infinity]])) as Range;
  for (const { c } of stage1) if (c.hard <= least + 1e-9) for (const k of AXES) { const v = c.totals[k], r = range[k]; if (v < r[0]) r[0] = v; if (v > r[1]) r[1] = v; }
  // The dearest remaining parts are not in stage 1, so widen the cost range to include them.
  range.cost[1] += sum(byCost.at(-1)!) - sum(byCost[0]);

  // When plenty of designs share the lowest miss, the rest can never be shortlisted.
  const lowest = stage1.filter((x) => x.c.hard <= least + 1e-9), pool = lowest.length >= 60 ? lowest : stage1;

  // Stage 2: for each preset, combine its best cores with every remaining set.
  const best = {} as Record<PresetName, { c: Candidate; score: number }>;
  const better = (a: Candidate, sa: number, b: Candidate, sb: number) => a.hard - b.hard || a.target - b.target || sb - sa;
  for (const [name, w] of Object.entries(presetWeights(req)) as [PresetName, Weights][]) {
    if (only && name !== only) continue;
    const ranked = pool.map((x) => ({ ...x, s: weigh(scores(x.c.totals, range), w) })).sort((a, b) => better(a.c, a.s, b.c, b.s));
    const shortlist = [...new Set(ranked.slice(0, 60).map((x) => x.core))].slice(0, 25);
    for (const core of shortlist) {
      const blocked = blockedBy(core);
      for (const extra of bundles) {
        if (!fits(blocked, extra)) continue;
        const c = assess([...core, ...extra]), s = weigh(scores(c.totals, range), w), cur = best[name];
        if (!cur || better(c, s, cur.c, cur.score) < 0) best[name] = { c, score: s };
      }
    }
  }
  return { best, searched };
}

const toDesign = (parts: Part[]): Design => Object.fromEntries(parts.map((p) => [p.slot, p.id]));

export function buildPresets(cat: Catalogue, req: Requirements): BuildResult {
  const start = performance.now();
  const space = enumerate(cat, req);
  const { best, searched } = search(cat, req, space);
  if (!best) return { presets: [], relaxations: [], searched, ms: performance.now() - start };
  const presets: Preset[] = (['Budget', 'Balanced', 'Performance'] as PresetName[]).map((name) => {
    const design = toDesign(best[name].c.parts);
    return { name, design, score: Math.round(best[name].score), evaluation: evaluate(cat, design, req) };
  });
  const relaxations: Relaxation[] = [];
  if (!presets.some((p) => p.evaluation.feasible)) {
    // Nothing fits: drop one limit at a time to tell the PM which single change would unlock a design.
    const say: Record<LimitKey, (t: Totals, hull: Part) => string> = {
      bollardPull: (t) => `accept ${t.bollardPull.toFixed(1)} t`, speed: (t) => `accept ${t.speed.toFixed(1)} kn`, endurance: (t) => `accept ${t.endurance.toFixed(1)} h`,
      chargeTime: (t) => `accept ${t.charge.toFixed(2)} h`, budget: (t) => `raise it to ${money(Math.ceil(t.cost / 1e4) * 1e4)}`, deliveryBy: (t) => `accept ${t.lead} weeks`,
      lengthMin: (_, h) => `accept ${h.hull!.length} m`, lengthMax: (_, h) => `accept ${h.hull!.length} m`,
    };
    const names: Record<LimitKey, string> = { bollardPull: 'Bollard pull', speed: 'Speed', endurance: 'Endurance', chargeTime: 'Charge time', budget: 'Budget', deliveryBy: 'Delivery', lengthMin: 'Minimum length', lengthMax: 'Maximum length' };
    for (const k of Object.keys(say) as LimitKey[]) {
      if (req[k].value === null || req[k].level !== 'hard') continue;
      // As a target the limit is still approached as closely as possible, so the message states the smallest concession.
      const r = search(cat, { ...req, [k]: { ...req[k], level: 'target' } } as Requirements, space, 'Budget').best?.Budget.c;
      if (r && r.hard === 0) relaxations.push({ label: names[k], message: say[k](r.totals, r.parts[0]) });
    }
  }
  return { presets, relaxations, searched, ms: performance.now() - start };
}

export interface SlotOption { part: Part; evaluation: Evaluation; blocked: string | null; current: boolean }

/** Every part for a slot, evaluated in place in the current design. */
export function listOptions(cat: Catalogue, d: Design, slot: SlotId, req: Requirements): SlotOption[] {
  const others = partsOf(cat, { ...d, [slot]: undefined });
  return cat.bySlot[slot].map((part) => ({
    part, current: d[slot] === part.id, evaluation: evaluate(cat, { ...d, [slot]: part.id }, req),
    blocked: part.source === 'none' ? 'Out of stock with no active supplier' : others.map((o) => conflict(cat, o, part)).find(Boolean) ?? null,
  })).sort((a, b) => Number(!!a.blocked) - Number(!!b.blocked) || a.part.cost.median - b.part.cost.median);
}

export type Objective = 'cheaper' | 'faster' | 'greener' | 'better' | 'stronger' | 'longer' | 'quicker_speed' | 'charge';
const GAIN: Record<Objective, (t: Totals) => number> = {
  cheaper: (t) => -t.cost, faster: (t) => -t.lead, greener: (t) => -t.co2, better: (t) => t.quality, stronger: (t) => t.bollardPull,
  longer: (t) => t.endurance, quicker_speed: (t) => t.speed, charge: (t) => -t.charge,
};
/** For lead time and quality, judge the part itself: a design total may be set by another slot. */
const PART_GAIN: Partial<Record<Objective, (p: Part) => number>> = { faster: (p) => -p.lead, better: (p) => p.quality + p.supplierQuality };

/** Best part in a slot for an objective, without breaking any check that passes today. */
export function optimiseSlot(cat: Catalogue, d: Design, slot: SlotId, objective: Objective, req: Requirements): Part | null {
  const now = evaluate(cat, d, req);
  const failing = new Set(now.checks.filter((c) => !c.ok).map((c) => c.id));
  const currentPart = d[slot] ? cat.byId.get(d[slot]!) : undefined;
  const gain = (o: { part: Part; t: Totals }) => PART_GAIN[objective]?.(o.part) ?? GAIN[objective](o.t);
  const base = currentPart ? gain({ part: currentPart, t: now.totals }) : -Infinity;
  const options = listOptions(cat, d, slot, req)
    .filter((o) => !o.current && !o.blocked && o.evaluation.checks.every((c) => c.ok || failing.has(c.id)))
    .map((o) => ({ part: o.part, g: gain({ part: o.part, t: o.evaluation.totals }), cost: o.evaluation.totals.cost }))
    .filter((o) => o.g > base + 1e-9)
    .sort((a, b) => b.g - a.g || a.cost - b.cost);
  return options[0]?.part ?? null;
}
