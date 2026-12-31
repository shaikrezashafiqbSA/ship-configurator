import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { buildCatalogue, SAMPLE } from '../src/data/catalogue';
import { buildPresets } from '../src/engine/select';
import { parseSpec } from '../src/agent/parser';

const cat = buildCatalogue(SAMPLE);
const brief = parseSpec(readFileSync('specs/client_rfq_selat_harbour_tug.md', 'utf8'));

it('says what blocks an impossible budget', () => {
  const r = buildPresets(cat, { ...brief, budget: { ...brief.budget, value: 6e6 } });
  expect(r.presets.every((x) => !x.evaluation.feasible)).toBe(true);
  const fix = r.relaxations.find((x) => x.label === 'Budget')!;
  const need = Number(fix.message.match(/[\d.]+/)![0]) * 1e6;
  expect(buildPresets(cat, { ...brief, budget: { ...brief.budget, value: need } }).presets[0].evaluation.feasible).toBe(true);
  // S$0.3M less must not work, or the advice was too generous.
  expect(buildPresets(cat, { ...brief, budget: { ...brief.budget, value: need - 3e5 } }).presets[0].evaluation.feasible).toBe(false);
  console.log(`infeasible build: ${Math.round(r.ms)} ms`, r.relaxations);
}, 20000);
