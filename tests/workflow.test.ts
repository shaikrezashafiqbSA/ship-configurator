import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSpec } from '../src/agent/parser';
import { buildCatalogue, SAMPLE } from '../src/data/catalogue';
import { evaluate } from '../src/engine/evaluate';
import { draftItqs } from '../src/engine/itq';
import { buildPresets } from '../src/engine/select';
import { EDGES, flowStatus, NODES, openQuestions } from '../src/workflow';

const cat = buildCatalogue(SAMPLE);
const idle = { cat, req: null, file: null, busy: false, stale: false, result: null, design: {}, preset: null, ev: null, drafts: 0, itqOpened: false, ai: false, toolCalls: 0 };
const email = parseSpec(readFileSync('specs/client_email_kepulauan_tug.txt', 'utf8'), new Date());

describe('workflow map', () => {
  it('draws every wire between nodes that exist, and shows the unused table as unconnected', () => {
    const ids = new Set(NODES.map((n) => n.id));
    for (const [a, b] of EDGES) { expect(ids.has(a)).toBe(true); expect(ids.has(b)).toBe(true); }
    expect(EDGES.flat()).not.toContain('history');
  });
  it('the table shown as unused really has no effect on a design', () => {
    const header = SAMPLE.itq_history.split('\n')[0], without = buildCatalogue({ ...SAMPLE, itq_history: `${header}\n` });
    expect(buildPresets(without, email).presets.map((p) => p.design)).toEqual(buildPresets(cat, email).presets.map((p) => p.design));
  });
  it('waits for a spec, then follows the design through to procurement', () => {
    const before = flowStatus(idle);
    expect(before.spec.state).toBe('now'); expect(before.design.state).toBe('waiting'); expect(before.procure.state).toBe('waiting');
    const result = buildPresets(cat, email), p = result.presets[1], drafts = draftItqs(cat, p.design, email).drafts.length;
    const run = { ...idle, req: email, file: 'email.txt', result, design: p.design, preset: p.name, ev: evaluate(cat, p.design, email), drafts };
    const after = flowStatus(run);
    expect(openQuestions(email)).toBeGreaterThan(0); expect(after.read.state).toBe('warn');
    expect(after.design).toEqual({ state: 'done', text: '3 designs' }); expect(after.test.state).toBe('done');
    expect(after.procure).toEqual({ state: 'now', text: `${drafts} drafts ready` });
    expect(flowStatus({ ...run, itqOpened: true }).procure.state).toBe('done');
  });
});
