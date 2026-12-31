// Rule-based spec reader. It fills only what the document states: a missing value stays empty, and
// readings that disagree are returned as candidates for the PM to choose between.
import type { EquipmentId, Field, Requirements, WeightKey, Weights } from '../engine/types';

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fourteen: 14, fifteen: 15, sixteen: 16, eighteen: 18, twenty: 20 };
export const NUM = String.raw`(\d[\d,]*(?:\.\d+)?|\b(?:${Object.keys(WORDS).join('|')})\b)(?:\s*\(\s*\d+\s*\))?`;
export const toNum = (s: string) => WORDS[s.toLowerCase()] ?? Number(s.replace(/,/g, ''));

type NumKey = 'bollardPull' | 'speed' | 'endurance' | 'chargeTime' | 'length' | 'months' | 'crew' | 'loadPct' | 'winchBrake';
/** Each unit has labels that claim a number and rival labels (null) that rule it out. The nearest label wins. */
const RULES: { unit: string; labels: [NumKey | null, RegExp][] }[] = [
  { unit: String.raw`\s*-?(?:t|tons?|tonnes?|tf|TBP|MT)\b`, labels: [
    ['bollardPull', /bollard[\s-]*pull|\bBP\b|\bTBP\b|static pull/gi],
    ['winchBrake', /brake(?:\s*holding)?(?:\s*(?:load|force|capacity))?|holding load/gi],
    [null, /astern|winch|SWL|displacement|crane|hook|deadweight|\bGT\b|line pull|staple|sideways/gi]] },
  { unit: String.raw`\s*-?(?:kn|knots?|kts?)\b`, labels: [
    ['speed', /(?:free[\s-]*running|service|transit|maximum|max\.?|top)?\s*speed|free[\s-]*running/gi],
    [null, /wind|current|tow(?:ing)? speed|escort|gust|astern/gi]] },
  { unit: String.raw`\s*-?(?:h|hrs?|hours?|minutes?|mins?)\b`, labels: [
    ['endurance', /endurance|autonomy|between charges|(?:single|one|full|per) charge|without (?:re)?charging|on batter(?:y|ies)|battery operation|running time/gi],
    ['chargeTime', /(?:re)?charg(?:e|ed|es|ing)\b|turnaround/gi],
    [null, /response|notice|fire|per day|per year|pumping|working hours|maintenance|trial/gi]] },
  { unit: String.raw`\s*-?(?:m|metres?|meters?)\b(?!\s*(?:\d|\/|³|3))`, labels: [
    ['length', /length(?:\s*overall)?|\bLOA\b|\blong\b|\blonger than\b/gi],
    [null, /beam|breadth|draft|draught|depth|height|rope|\bline\b|cable|distance|radius|hose|air/gi]] },
  { unit: String.raw`\s*-?(?:months?|weeks?)\b`, labels: [
    ['months', /deliver(?:y|ed)?|handover|hand over|completion|in service|contract (?:signature|award)/gi],
    [null, /warrant(?:y|ies)|guarantee|valid(?:ity)?|payment|defects|docking|interval/gi]] },
  { unit: String.raw`\s*-?(?:persons?|crew(?:\s*members)?|people|berths?|pax)\b`, labels: [['crew', /crew|accommodat\w*|berths?|complement|manning/gi], [null, /passengers?|trainees?/gi]] },
  { unit: String.raw`\s*(?:%|per ?cent)`, labels: [
    ['loadPct', /average|mean|load|duty|\bMCR\b|power/gi],
    [null, /batter(?:y|ies)|state of charge|\bSoC\b|charg\w*|payment|weight(?:ing)?|cost|price|retention|\bto\b|deposit/gi]] },
];

const SKIP = /\b(existing|our current|currently operate|present fleet|current fleet|older tugs?|previous tugs?|for information only|for reference only)\b/i;
const SOFT = /\b(target|prefer\w*|desir\w*|ideally|aim(?:ing)?|nice to have|would like|if possible|hope)\b/i;
const FIRM = /\b(must|shall|mandatory|minimum|at least|not less than|no less than|no(?:t)? more than|required|not exceed\w*|at most|maximum|within)\b|[≥≤]/i;

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Lines, then sentences. Table rows arrive as "Label | value". */
export function segments(text: string): string[] {
  const lines = text.replace(/\r/g, '').replace(/[–—−]/g, '-').replace(/\u00a0/g, ' ').split('\n')
    .map((l) => clean(l.replace(/^\s*(?:[-*•+]|#+|>)\s+/, '').replace(/^\s*\|(.*)\|\s*$/, '$1').replace(/\*\*|__|`/g, '')))
    .filter((l) => l && !/^[\s|:-]+$/.test(l));
  return lines.flatMap((l) => l.split(/(?<=[.;!?])\s+(?=[A-Z(])/)).map(clean).filter(Boolean);
}

export const field = <T,>(level: 'hard' | 'target'): Field<T> => ({ value: null, source: null, level });

function nearest(seg: string, start: number, end: number, labels: [NumKey | null, RegExp][]): NumKey | null {
  let best: NumKey | null = null, dist = Infinity;
  for (const [key, re] of labels) for (const m of seg.matchAll(re)) {
    const a = m.index, b = a + m[0].length;
    // A label normally comes before its number, so one that follows must be clearly closer.
    const d = b <= start ? start - b : a >= end ? (a - end) * 1.5 + 2 : 0;
    if (d < dist) { dist = d; best = key; }
  }
  return dist < 110 ? best : null;
}

export function addMonths(from: Date, months: number): string {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(from.getUTCDate(), last));
  return d.toISOString().slice(0, 10);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function findDate(s: string): string | null {
  const iso = s.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (iso) return iso[0];
  const dmy = s.match(/\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(20\d\d)\b/i);
  if (!dmy) return null;
  const y = Number(dmy[3]), m = MONTHS.indexOf(dmy[2].toLowerCase());
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, dmy[1] ? Math.min(Number(dmy[1]), last) : last)).toISOString().slice(0, 10);
}

/** Collapses the readings for a field: one value fills it, several become candidates. */
export function settle<T>(f: Field<T>, found: { value: T; source: string }[], what: string) {
  const uniq = [...new Map(found.map((x) => [JSON.stringify(x.value), x])).values()];
  if (uniq.length === 1) { f.value = uniq[0].value; f.source = uniq[0].source; }
  else if (uniq.length > 1) { f.candidates = uniq; f.note = `The document gives ${uniq.length} different values for ${what}. Pick one.`; }
  const src = uniq[0]?.source ?? '';
  if (SOFT.test(src)) f.level = 'target'; else if (FIRM.test(src)) f.level = 'hard';
}

const EQUIP: [EquipmentId, RegExp][] = [
  ['render_recovery', /render[\s/-]*(?:and[\s-]*)?recover\w*/i],
  ['aft_winch', /\baft\b[^.;|]{0,30}winch|winch[^.;|]{0,25}\baft\b|towing winch|tow winch/i],
  ['bow_staple', /bow staple|staple/i],
  ['fenders', /fender/i],
  ['tow_hook', /tow(?:ing)?[\s-]hook/i],
  ['fifi1', /fi[\s-]?fi[\s-]*(?:class\s*)?(?:1|I)\b|fire[\s-]?fighting/i],
  ['view_360', /360|all[\s-]round (?:view|visibility)/i],
  ['generator', /back-?up gen\w*|generator|gen-?set/i],
  ['position_keeping', /position[\s-]keeping|dynamic positioning|\bDP ?1\b/i],
];
const NEGATED = /\b(not required|not needed|no need|not necessary|optional\w*|if possible|without|exclud\w*|nice to have|as an option|may offer)\b/i;

const WEIGHT_WORDS: [WeightKey, string][] = [
  ['cost', 'cost|price'], ['lead', 'lead[\\s-]*time|delivery|schedule'], ['performance', 'performance|technical'], ['quality', 'quality|reliability'], ['emissions', 'emissions?|environment\\w*|sustainability'],
];

export function parseSpec(text: string, now = new Date()): Requirements {
  const segs = segments(text);
  const usable = segs.filter((s) => !SKIP.test(s));
  const r: Requirements = {
    title: '', vesselType: field('hard'), propulsion: field('hard'), bollardPull: field('hard'), speed: field('target'), endurance: field('hard'), loadPct: field('hard'),
    chargeTime: field('target'), lengthMin: field('hard'), lengthMax: field('hard'), crew: field('hard'), winchBrake: field('hard'), unchecked: [], budget: field('hard'), deliveryBy: field('hard'), equipment: field('hard'), weights: field('target'),
  };
  r.title = (segs.find((s) => /^(project|subject|title|re)\b\s*[:|]/i.test(s))?.replace(/^\w+\s*[:|]\s*/, '') ?? segs[0] ?? 'Untitled spec').slice(0, 90);

  // Vessel type and propulsion
  const tug = usable.find((s) => /\btugs?\b/i.test(s));
  const other = usable.map((s) => ({ s, m: s.match(/\b(dredger|ferry|crew ?boat|patrol boat|supply vessel|\bOSV\b|bulk carrier|tanker|yacht|container ship|landing craft)\b/i) })).find((x) => x.m);
  const asd = usable.find((s) => /\bASD\b|azimuth/i.test(s));
  if (tug) { r.vesselType.value = asd ? 'ASD tug' : 'harbour tug'; r.vesselType.source = asd && /\btug/i.test(asd) ? asd : tug; }
  else if (other) { r.vesselType.value = other.m![0].toLowerCase(); r.vesselType.source = other.s; }
  const electric = usable.find((s) => /battery[\s-]*electric|fully electric|all[\s-]electric|100% electric|battery[\s-]powered|\belectric\b[^.;|]{0,30}\btugs?\b/i.test(s) && !/hybrid/i.test(s));
  const hybrid = usable.find((s) => /hybrid/i.test(s) && !NEGATED.test(s) && !/\bnot? (?:a )?hybrid/i.test(s));
  const diesel = usable.find((s) => /\bdiesel\b/i.test(s) && !/generator|gen-?set|back-?up|replac|instead|\bno\b|\bnot\b/i.test(s));
  if (electric && hybrid) { r.propulsion.candidates = [{ value: 'electric', source: electric }, { value: 'hybrid', source: hybrid }]; r.propulsion.note = 'The document mentions both electric and hybrid. Pick one.'; }
  else if (electric ?? hybrid ?? diesel) { r.propulsion.value = electric ? 'electric' : hybrid ? 'hybrid' : 'diesel'; r.propulsion.source = (electric ?? hybrid ?? diesel)!; }

  // Numbers with units
  const got: Record<NumKey, { value: number; source: string }[]> = { bollardPull: [], speed: [], endurance: [], chargeTime: [], length: [], months: [], crew: [], loadPct: [], winchBrake: [] };
  const lenMin: { value: number; source: string }[] = [], lenMax: { value: number; source: string }[] = [];
  const range = new RegExp(String.raw`${NUM}\s*m?\s*(?:to|-|and)\s*${NUM}\s*m(?:et(?:er|re)s?)?\b`, 'gi');
  for (const seg of usable) {
    let rest = seg;
    for (const m of seg.matchAll(range)) {
      if (nearest(seg, m.index, m.index + m[0].length, RULES[3].labels) !== 'length') continue;
      lenMin.push({ value: toNum(m[1]), source: seg }); lenMax.push({ value: toNum(m[2]), source: seg });
      rest = rest.replace(m[0], ' '.repeat(m[0].length));
    }
    for (const { unit, labels } of RULES) for (const m of rest.matchAll(new RegExp(NUM + unit, 'gi'))) {
      const key = nearest(rest, m.index, m.index + m[0].length, labels);
      if (!key) continue;
      let value = toNum(m[1]);
      if ((key === 'endurance' || key === 'chargeTime') && /min/i.test(m[0].slice(m[1].length))) value /= 60;
      if (key === 'months' && /week/i.test(m[0])) value = value * 12 / 52;
      if (key === 'length') {
        const before = rest.slice(Math.max(0, m.index - 45), m.index);
        if (/exceed|at most|max|up to|under|less than|not (?:be )?longer|no longer|below|≤|</i.test(before) && !/not less/i.test(before)) lenMax.push({ value, source: seg });
        else if (/at least|min|not less|over|≥|>/i.test(before)) lenMin.push({ value, source: seg });
        else {
          lenMin.push({ value: Math.round(value * 9.5) / 10, source: seg }); lenMax.push({ value: Math.round(value * 10.5) / 10, source: seg });
          r.lengthMin.note = r.lengthMax.note = `A single length of ${value} m was read as plus or minus 5%.`;
        }
      } else got[key].push({ value, source: seg });
    }
    // "crew of 4", "manning: 4"
    const crew = seg.match(new RegExp(String.raw`\b(?:crew(?:\s+(?:size|complement))?|manning)\s*(?:of|:|\||for|is)?\s*${NUM}(?!\s*(?:%|h|m|t|k)\w*\b)`, 'i'));
    if (crew) got.crew.push({ value: toNum(crew[1]), source: seg });
  }
  settle(r.bollardPull, got.bollardPull, 'bollard pull'); settle(r.speed, got.speed, 'speed'); settle(r.endurance, got.endurance, 'endurance');
  settle(r.chargeTime, got.chargeTime, 'charge time'); settle(r.loadPct, got.loadPct, 'average load'); settle(r.crew, got.crew, 'crew size'); settle(r.winchBrake, got.winchBrake, 'winch brake load');
  settle(r.lengthMin, lenMin, 'minimum length'); settle(r.lengthMax, lenMax, 'maximum length');

  // Delivery: a stated date, or months counted from today
  const dates = usable.filter((s) => /deliver|handover|hand over|in service|completion/i.test(s)).flatMap((s) => { const d = findDate(s); return d ? [{ value: d, source: s }] : []; });
  settle(r.deliveryBy, dates.length ? dates : got.months.map((x) => ({ value: addMonths(now, Math.round(x.value)), source: x.source })), 'delivery');
  if (!dates.length && r.deliveryBy.value) r.deliveryBy.note = `${Math.round(got.months[0].value)} months, counted from today as the contract date.`;

  // Budget: Singapore dollars only, no silent conversion
  const budgets: { value: number; source: string }[] = [], unclear: { value: number; source: string }[] = [];
  let foreign = '';
  for (const seg of usable) {
    if (!/budget|price|cost|funds?|funding|spend|ceiling|capex|contract value/i.test(seg) || /damages|per day|deposit|bond|penalt|insurance|per kwh/i.test(seg)) continue;
    for (const m of seg.matchAll(/(S\$|SGD|US\$|USD|EUR|€|IDR|MYR|RM|\$)?\s*(\d[\d,]*(?:\.\d+)?)\s*(million|mil\b|mn\b|m\b|k\b)?\s*(SGD|USD|EUR|Singapore dollars|US dollars)?/gi)) {
      const cur = (m[1] ?? m[4] ?? '').toUpperCase();
      const value = toNum(m[2]) * (/^m/i.test(m[3] ?? '') ? 1e6 : /^k/i.test(m[3] ?? '') ? 1e3 : 1);
      if (value < 5e5) continue;
      if (/^(S\$|SGD|SINGAPORE)/.test(cur)) budgets.push({ value, source: seg });
      else if (cur === '$' || !cur) unclear.push({ value, source: seg });
      else foreign = seg;
    }
  }
  settle(r.budget, budgets, 'budget');
  if (!budgets.length && unclear.length) { r.budget.candidates = unclear; r.budget.note = 'The currency is not stated. Confirm this is Singapore dollars.'; }
  else if (!budgets.length && foreign) { r.budget.source = foreign; r.budget.note = 'The budget is not in Singapore dollars. Enter the S$ amount.'; }

  // Must-have equipment. A clause that calls an item optional or not required does not count.
  const items: EquipmentId[] = [], from: string[] = [], optional: string[] = [];
  for (const seg of usable) for (const [id, re] of EQUIP) {
    for (const clause of seg.split(/[,;]|\.\s| but | though /)) {
      if (!re.test(clause)) continue;
      if (id === 'fifi1' && /fi[\s-]?fi[\s-]*[23]/i.test(clause)) { optional.push('fire-fighting above FiFi 1 (not in the catalogue)'); continue; }
      if (NEGATED.test(clause) || (NEGATED.test(seg) && seg.split(/[,;]/).length === 1)) { optional.push(clean(clause).replace(/[.]$/, '').slice(0, 90)); continue; }
      if (!items.includes(id)) items.push(id);
      if (!from.includes(seg)) from.push(seg);
    }
  }
  if (items.length) { r.equipment.value = items; r.equipment.source = from.join(' / '); }
  if (optional.length) r.equipment.note = `Not treated as must-have: ${[...new Set(optional)].join('; ')}.`;

  // Priority weights
  const w: Partial<Weights> = {}; const wsrc: string[] = [];
  for (const seg of usable) {
    if (/\bload\b|charge/i.test(seg)) continue;
    for (const [key, words] of WEIGHT_WORDS) {
      const m = seg.match(new RegExp(String.raw`\b(?:${words})\b[^0-9%;,]{0,40}?(\d{1,2}(?:\.\d+)?\s*%|0?\.\d+)`, 'i'));
      if (m && w[key] === undefined) { w[key] = m[1].includes('%') ? parseFloat(m[1]) / 100 : Number(m[1]); if (!wsrc.includes(seg)) wsrc.push(seg); }
    }
  }
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  if (Object.keys(w).length === 5 && Math.abs(sum - 1) < 0.02) { r.weights.value = w as Weights; r.weights.source = wsrc.join(' / '); }
  else if (Object.keys(w).length > 1) { r.weights.source = wsrc.join(' / '); r.weights.note = `The stated weights do not cover all five criteria or do not add up to 100% (${Math.round(sum * 100)}%). Equal weights are in use.`; }
  else r.weights.note = 'No priorities stated. Equal weights are in use.';

  // Anything that reads like a requirement but fed no field is listed for the PM.
  const used = new Set<string>();
  for (const f of Object.values(r)) if (f && typeof f === 'object' && 'level' in f) { f.source?.split(' / ').forEach((s: string) => used.add(s)); f.candidates?.forEach((c: { source: string }) => used.add(c.source)); }
  const measured = new RegExp(NUM + '(?:' + RULES.map((x) => x.unit).join('|') + ')', 'i');
  r.unchecked = [...new Set(usable.filter((s) => !used.has(s) && !(r.propulsion.value && !measured.test(s) && /electric|azimuth/i.test(s)) && !/:$/.test(s) && (measured.test(s) || /\b(must|shall|mandatory|need|required)\b/i.test(s)) && !optional.some((o) => s.includes(o.slice(0, 40)))))];
  return r;
}

/** Reasons this spec is outside what the catalogue can build. */
export function unsupported(r: Requirements): string | null {
  if (r.vesselType.value && !/tug/.test(r.vesselType.value)) return `This spec describes a ${r.vesselType.value}. The parts catalogue covers electric harbour tugs only.`;
  if (r.propulsion.value === 'diesel') return 'This spec asks for diesel propulsion. The parts catalogue covers battery-electric and hybrid tugs only.';
  if (!r.vesselType.value && r.bollardPull.value === null && r.endurance.value === null) return 'No vessel requirements were found in this document.';
  return null;
}
