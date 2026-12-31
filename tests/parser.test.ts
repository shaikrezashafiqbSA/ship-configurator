import { readFileSync } from 'node:fs';
import mammoth from 'mammoth';
import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { htmlToLines, pdfItemsToLines, type PdfItem } from '../src/data/readFile';
import { parseSpec, unsupported } from '../src/agent/parser';

const now = new Date('2026-12-30T00:00:00Z');
const parse = (t: string) => parseSpec(t, now);
const base = 'specs/client_rfq_selat_harbour_tug';
const values = (t: string) => Object.fromEntries(Object.entries(parse(t)).filter(([, v]) => v && typeof v === 'object' && 'level' in v).map(([k, v]) => [k, (v as { value: unknown }).value]));
const rfq = {
  vesselType: 'ASD tug', propulsion: 'electric', bollardPull: 50, speed: 12, endurance: 6, loadPct: 30, chargeTime: 2, lengthMin: 24, lengthMax: 28, crew: 4, winchBrake: 120, budget: 14e6, deliveryBy: '2028-06-30',
  equipment: ['aft_winch', 'bow_staple', 'fenders', 'fifi1', 'view_360'], weights: { cost: 0.3, lead: 0.2, performance: 0.2, quality: 0.15, emissions: 0.15 },
};

describe('the RFQ reads the same in every format', () => {
  it('md', () => expect(values(readFileSync(`${base}.md`, 'utf8'))).toEqual(rfq));
  it('docx', async () => expect(values(htmlToLines((await mammoth.convertToHtml({ path: `${base}.docx` })).value))).toEqual(rfq));
  it('pdf', async () => {
    const pdf = await getDocument({ data: new Uint8Array(readFileSync(`${base}.pdf`)) }).promise;
    const lines: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) lines.push(...pdfItemsToLines((await (await pdf.getPage(i)).getTextContent()).items as PdfItem[]));
    expect(values(lines.join('\n'))).toEqual(rfq);
  });
  it('lists the warranty clause as not checked', () => expect(parse(readFileSync(`${base}.md`, 'utf8')).unchecked.join()).toContain('warranty of at least 12 months'));
});

it('reads an informal email and leaves gaps empty', () => {
  const r = parse(readFileSync('specs/client_email_kepulauan_tug.txt', 'utf8'));
  expect(r).toMatchObject({ bollardPull: { value: 42 }, speed: { value: 11.5, level: 'target' }, endurance: { value: 4 }, chargeTime: { value: 1.5 }, lengthMin: { value: null }, lengthMax: { value: 26 }, loadPct: { value: null }, crew: { value: 4 }, deliveryBy: { value: '2028-06-30' }, weights: { value: null } });
  expect(r.budget.value).toBeNull(); expect(r.budget.candidates![0].value).toBe(11.5e6);
  expect(r.equipment.value).not.toContain('fifi1');
});

describe('wording clients use', () => {
  it.each([
    ['We need 60 TBP electric tug, LOA max 27.5 m, beam 12 m.', { bollardPull: 60, lengthMax: 27.5, lengthMin: null }],
    ['Bollard pull: 55 tonnes ahead, 50 tonnes astern. Speed 12.5 kts.', { bollardPull: 55, speed: 12.5 }],
    ['An endurance of eight hours, recharging within 90 minutes, and wind up to 30 knots.', { endurance: 8, chargeTime: 1.5, speed: null }],
    ['Electric tug. Budget SGD 13,500,000. Delivery by 31 March 2028. Liquidated damages of SGD 600,000 apply.', { budget: 13.5e6, deliveryBy: '2028-03-31' }],
    ['The maximum price is S$12.5m. Delivery within 78 weeks.', { budget: 12.5e6, deliveryBy: '2028-06-30' }],
    ['Our current tug has 40 t bollard pull. The new tug shall have a bollard pull of 52 t.', { bollardPull: 52 }],
  ] as [string, Record<string, unknown>][])('%s', (text, want) => expect(values(text)).toMatchObject(want));
  it('offers both readings when the document contradicts itself', () => {
    const r = parse('Electric tug with a bollard pull of 50 t.\nAnnex A: bollard pull shall be 60 t.');
    expect(r.bollardPull.value).toBeNull(); expect(r.bollardPull.candidates!.map((c) => c.value)).toEqual([50, 60]);
  });
  it('does not convert foreign currency', () => { const r = parse('Electric tug, budget USD 10 million.'); expect(r.budget.value).toBeNull(); expect(r.budget.note).toContain('not in Singapore dollars'); });
  it('declines vessels it cannot build', () => {
    expect(unsupported(parse('We need a trailing suction hopper dredger with a 5,000 m3 hopper.'))).toContain('dredger');
    expect(unsupported(parse('Diesel harbour tug, 50 t bollard pull.'))).toContain('diesel');
    expect(unsupported(parse('Minutes of the annual staff dinner committee.'))).toContain('No vessel requirements');
    expect(unsupported(parse(readFileSync(`${base}.md`, 'utf8')))).toBeNull();
  });
});
