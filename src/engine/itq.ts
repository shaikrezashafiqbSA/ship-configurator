import { partsOf } from './evaluate';
import type { Catalogue, Design, Part, Requirements, Supplier } from './types';

export interface ItqDraft { supplier: Supplier; parts: Part[]; text: string; file: string }

const specLine = (p: Part) => [
  p.powerKw && `${p.powerKw} kW`, p.capacityKwh && `${p.capacityKwh} kWh`, p.voltage && `${p.voltage} V DC`, p.brakeT && `${p.brakeT} t brake holding load`,
  p.hull && `length ${p.hull.length} m, beam ${p.hull.beam} m, draft ${p.hull.draft} m`,
].filter(Boolean).join(', ');

/** One draft per supplier. Parts already in the yard are listed separately and need no quotation. */
export function draftItqs(cat: Catalogue, d: Design, req: Requirements, now = new Date()): { drafts: ItqDraft[]; fromStock: Part[] } {
  const parts = partsOf(cat, d);
  const groups = new Map<Supplier, Part[]>();
  for (const p of parts.filter((x) => x.source === 'supplier')) {
    const lead = (s: Supplier) => { const l = cat.purchases.filter((b) => b.partId === p.id && b.supplierId === s.id).map((b) => b.leadWeeks); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : s.typicalLead; };
    // A point of quality rating is worth ten weeks of lead time when choosing whom to invite.
    [...p.suppliers].sort((a, b) => b.quality - lead(b) / 10 - (a.quality - lead(a) / 10)).slice(0, 3).forEach((s) => groups.set(s, [...(groups.get(s) ?? []), p]));
  }
  const day = (n: number) => new Date(now.getTime() + n * 864e5).toISOString().slice(0, 10);
  const drafts = [...groups].sort(([a], [b]) => a.id.localeCompare(b.id)).map(([supplier, items]) => ({
    supplier, parts: items, file: `ITQ-DRAFT-${supplier.id}.txt`,
    text: [
      'DRAFT, not sent', 'INVITATION TO QUOTE', '',
      `Date: ${day(0)}`, 'From: Straits Marine Services, Procurement', `To: ${supplier.name} (${supplier.email})`, `Project: ${req.title}`, '',
      'Please quote for the supply of the following items:', '',
      ...items.flatMap((p, i) => [`${i + 1}. ${p.name}`, `   Reference: ${p.id}`, `   Quantity: ${p.qty}`, ...(specLine(p) ? [`   Specification: ${specLine(p)}`] : []), `   Minimum warranty: ${p.warranty} year${p.warranty > 1 ? 's' : ''}`, '']),
      `Vessel delivery date: ${req.deliveryBy.value ?? 'to be confirmed'}`, 'Please state: unit price in SGD, delivery time in weeks ex-works, warranty, and quotation validity.', `Reply by: ${day(14)}`, '',
      'Concept estimate, not an approved design. Specifications may change after detailed design and class review.', '',
    ].join('\n'),
  }));
  return { drafts, fromStock: parts.filter((p) => p.source === 'stock') };
}
