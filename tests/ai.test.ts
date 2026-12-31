import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { Agent, MAX_CALLS, unbacked } from '../src/agent/ai/agent';
import { Ai } from '../src/agent/ai/client';
import { toRequirements, type Extracted } from '../src/agent/ai/reader';
import { describeDesign, runTool, type Session } from '../src/agent/ai/tools';
import { parseSpec } from '../src/agent/parser';
import { buildCatalogue, SAMPLE } from '../src/data/catalogue';
import { evaluate } from '../src/engine/evaluate';
import { buildPresets } from '../src/engine/select';

const cat = buildCatalogue(SAMPLE), now = new Date('2026-12-31');
const email = readFileSync('specs/client_email_kepulauan_tug.txt', 'utf8'), req = parseSpec(email, now), built = buildPresets(cat, req);
const session = (): Session => ({ cat, req, design: built.presets[1].design, preset: 'Balanced', result: built, openItq: false, build: async (r) => buildPresets(cat, r) });

const blank: Extracted = { title: 'T', vessel: { kind: 'not_stated', description: '', quote: '' }, propulsion: [], readings: [], delivery_dates: [], equipment: [], weights: [], other_requirements: [] };
type Reading = Extracted['readings'][number];
const reading = (r: Partial<Reading>): Reading => ({ field: 'bollard_pull', relation: 'at_least', value: 42, unit: 'tonnes', strength: 'must', quote: 'She needs at least 42 tonnes of bollard pull', ...r });
const card = (text: string, ...readings: Reading[]) => toRequirements({ ...blank, readings }, text, now);

describe('checking what the AI read', () => {
  it('keeps a value whose quote is in the document', () => expect(card(email, reading({})).bollardPull).toMatchObject({ value: 42, level: 'hard' }));
  it('drops a value whose quote is not in the document', () => {
    const f = card(email, reading({ value: 60, quote: 'Bollard pull shall be 60 tonnes' })).bollardPull;
    expect(f.value).toBeNull(); expect(f.note).toMatch(/could not point to/);
  });
  it('asks when the number is not in its own quote', () => {
    const f = card(email, reading({ value: 45 })).bollardPull;
    expect(f.value).toBeNull(); expect(f.candidates).toEqual([{ value: 45, source: 'She needs at least 42 tonnes of bollard pull' }]);
  });
  it('converts units in code', () => {
    expect(card('recharge in under 90 minutes', reading({ field: 'charge_time', value: 90, unit: 'minutes', quote: 'recharge in under 90 minutes' })).chargeTime.value).toBe(1.5);
    expect(card('LOA max 85 ft', reading({ field: 'length', relation: 'at_most', value: 85, unit: 'feet', quote: 'LOA max 85 ft' })).lengthMax.value).toBeCloseTo(25.908, 3);
    expect(card('pull of 490 kN', reading({ value: 490, unit: 'kilonewtons', quote: 'pull of 490 kN' })).bollardPull.value).toBeCloseTo(49.966, 3);
  });
  it('offers both values when the document disagrees with itself', () => {
    const f = card('Bollard pull 50 t. Later: bollard pull 55 t.', reading({ value: 50, quote: 'Bollard pull 50 t' }), reading({ value: 55, quote: 'bollard pull 55 t' })).bollardPull;
    expect(f.value).toBeNull(); expect(f.candidates?.map((c) => c.value)).toEqual([50, 55]);
  });
  it('never assumes or converts a currency', () => {
    const m = (unit: Reading['unit'], text: string) => card(text, reading({ field: 'budget', relation: 'at_most', value: 11_500_000, unit, quote: text })).budget;
    expect(m('SGD', 'Budget S$11.5 million').value).toBe(11_500_000);
    expect(m('currency_not_stated', 'about 11.5 million to spend')).toMatchObject({ value: null, candidates: [{ value: 11_500_000 }] });
    expect(m('other_currency', 'Budget USD 11.5 million')).toMatchObject({ value: null, note: expect.stringMatching(/not in Singapore dollars/) });
  });
  it('rejects a delivery date whose year is not in the quote', () => {
    const d = (date: string, quote: string) => toRequirements({ ...blank, delivery_dates: [{ date, quote }] }, email, now).deliveryBy.value;
    expect(d('2028-06-15', 'Delivery by June 2028 at the latest')).toBe('2028-06-30');
    expect(d('2029-01-01', 'at the latest')).toBeNull();
  });
});

describe('tools', () => {
  it('swaps a part and reports the engine numbers', async () => {
    const s = session(), before = s.design.battery, options = (await runTool(s, 'list_slot_options', { slot: 'battery' })).text;
    const id = options.split('\n').find((l) => !/Fitted now|Cannot be/.test(l) && /\[BAT/.test(l))!.match(/\[(BAT-\d+)\]/)![1];
    const r = await runTool(s, 'swap_part', { slot: 'battery', part_id: id });
    expect(r.error).toBe(false); expect(s.design.battery).toBe(id); expect(id).not.toBe(before); expect(s.preset).toBeNull();
  });
  it('refuses bad input without touching the design', async () => {
    const s = session(), d = s.design;
    for (const [n, i] of [['swap_part', { slot: 'battery', part_id: 'BAT-99' }], ['swap_part', { slot: 'battery', part_id: 'WIN-01' }], ['swap_part', { slot: 'hull', part_id: null }], ['swap_part', { slot: 'mast' }], ['send_itqs', {}], ['cost_history', { part_id: 'X' }]] as const) expect((await runTool(s, n, i)).error).toBe(true);
    expect(s.design).toBe(d);
  });
  it('rebuilds for a new budget and explains an impossible one', async () => {
    const change = { limits: [{ field: 'budget_sgd', value: 3e6, level: 'must' }], add_equipment: [], remove_equipment: [], propulsion: null, delivery_by: null, weights: null }, s = session();
    const r = await runTool(s, 'update_requirements', change);
    expect(s.req.budget.value).toBe(3e6); expect(r.text).toMatch(/No design meets every hard requirement/);
    expect((await runTool(s, 'update_requirements', { ...change, limits: [], weights: { cost: 90, lead: 90, performance: 0, quality: 0, emissions: 0 } })).error).toBe(true);
  });
  it('drafts ITQs but has no way to send them', async () => { const s = session(), r = await runTool(s, 'draft_itqs', {}); expect(s.openItq).toBe(true); expect(r.text).toMatch(/Nothing was sent/); });
});

type Req = { messages: { role: string; content: unknown }[]; tool_choice?: { type: string } };
/** Stands in for the API with scripted answers, and records what was sent. */
function fake(script: (i: number, req: Req) => object[]) {
  const sent: Req[] = [];
  const create = async (r: Req) => { sent.push(structuredClone(r)); const content = script(sent.length - 1, r); return { content, stop_reason: content.some((b) => (b as { type: string }).type === 'tool_use') ? 'tool_use' : 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } }; };
  return { ai: new Ai({ beta: { messages: { create } } } as unknown as Anthropic), sent };
}
const call = (id: string, name: string, input: object) => ({ type: 'tool_use', id, name, input }), text = (t: string) => ({ type: 'text', text: t });

describe('agent loop', () => {
  it('runs the tool, returns its result and answers', async () => {
    const s = session(), { ai, sent } = fake((i) => (i ? [text('Switched to Budget.')] : [call('a', 'select_preset', { preset: 'Budget' })]));
    const t = await new Agent(ai).run(s, 'show the cheap one', () => {});
    expect(t).toEqual({ reply: 'Switched to Budget.', calls: ['select_preset'], unbacked: [] }); expect(s.preset).toBe('Budget');
    expect(sent[1].messages.at(-1)).toMatchObject({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', is_error: false }] });
    expect(sent[1].messages.slice(0, 1)).toEqual(sent[0].messages);
  });
  it('stops at the call limit and makes the model answer', async () => {
    const { ai, sent } = fake((i, r) => (r.tool_choice?.type === 'none' ? [text('Out of calls.')] : [call(`c${i}`, 'get_design', {})]));
    const t = await new Agent(ai).run(session(), 'loop', () => {});
    expect(t.calls).toHaveLength(MAX_CALLS); expect(t.reply).toBe('Out of calls.'); expect(sent.length).toBe(MAX_CALLS + 2);
  });
  it('ignores calls from a model that declined before a fallback', async () => {
    const s = session(), d = s.design, { ai } = fake(() => []);
    ai.client.beta.messages.create = (async () => ({ content: [call('x', 'select_preset', { preset: 'Budget' }), { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } }, text('Hello.')], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } })) as never;
    expect((await new Agent(ai).run(s, 'hi', () => {})).reply).toBe('Hello.'); expect(s.design).toBe(d);
  });
  it('flags a figure no tool returned, and allows rounding', () => {
    const known = describeDesign(session()), cost = evaluate(cat, built.presets[1].design, req).totals.cost / 1e6;
    expect(unbacked(`It costs S$${cost.toFixed(2)}M, about ${cost.toFixed(1)} million.`, known)).toEqual([]);
    expect(unbacked('It costs S$9.99M and takes 97 weeks.', known)).toEqual(['9.99M', '97 weeks']);
  });
});
