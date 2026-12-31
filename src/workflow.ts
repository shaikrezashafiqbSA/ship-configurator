import type { Catalogue, Design, Evaluation, PresetName, BuildResult, Requirements } from './engine/types';

export type StopId = 'spec' | 'read' | 'data' | 'design' | 'review' | 'test' | 'procure';
export type TableNode = 'parts' | 'compat' | 'stock' | 'suppliers' | 'purchases' | 'history';
export type PlannedNode = 'ai' | 'saved' | 'arena' | 'send';
export type NodeId = StopId | TableNode | PlannedNode;
export type State = 'done' | 'now' | 'warn' | 'bad' | 'waiting' | 'off' | 'unused' | 'planned';

export interface FlowNode {
  id: NodeId; kind: 'step' | 'table' | 'ai' | 'planned';
  title: string; who: string;
  /** How the node gets its data or answer. */
  method: string;
  what: string;
}

export const NODES: FlowNode[] = [
  { id: 'spec', kind: 'step', title: 'Client spec', who: 'You', method: 'File drop', what: 'You drop the document the client sent: Word, PDF, Markdown or text. It stays in this browser.' },
  { id: 'read', kind: 'step', title: 'Read requirements', who: 'App', method: 'Rules, no AI yet', what: 'The app pulls out bollard pull, speed, endurance, budget and the rest, and keeps the client’s sentence beside each one. Anything missing or contradictory comes back to you as a question.' },
  { id: 'data', kind: 'step', title: 'Find available parts', who: 'App', method: 'Table lookup', what: 'The app joins the procurement tables and keeps only parts that are in the yard in full quantity or have an active supplier. Nothing else can enter a design.' },
  { id: 'design', kind: 'step', title: 'Design the ship', who: 'App', method: 'Search and formulas', what: 'The engine searches compatible combinations of the available parts and returns three designs: Budget, Balanced and Performance. If nothing fits, it looks for a limit you could relax.' },
  { id: 'review', kind: 'step', title: 'Review and swap', who: 'You', method: 'Your decision', what: 'You compare the three designs, click any slot to swap a part, or type a change. Price, lead time and performance update each time.' },
  { id: 'test', kind: 'step', title: 'Virtual tests', who: 'App', method: 'Formulas', what: 'Each result is worked out by a formula you can open and read. These are concept estimates until a naval architect confirms the coefficients.' },
  { id: 'procure', kind: 'step', title: 'Procure', who: 'You', method: 'Table lookup', what: 'Prepare ITQs drafts one invitation to quote per supplier, using supplier ratings and past lead times. Parts already in the yard need no quote. Nothing is sent.' },
  { id: 'parts', kind: 'table', title: 'Parts and hulls', who: 'Data', method: 'Table lookup', what: 'What each part is and does: power, capacity, mass, rating and catalogue price. Read from slots.csv, parts.csv and hulls.csv.' },
  { id: 'compat', kind: 'table', title: 'Compatibility rules', who: 'Data', method: 'Table lookup', what: 'Pairs of parts that cannot go together, with the reason. Read from compatibility.csv.' },
  { id: 'stock', kind: 'table', title: 'Yard inventory', who: 'Data', method: 'Table lookup', what: 'What is on hand, where it is, and how soon it is ready. Read from inventory.csv.' },
  { id: 'suppliers', kind: 'table', title: 'Suppliers', who: 'Data', method: 'Table lookup', what: 'Who sells what, their rating, and whether they are active. Suspended suppliers are left out. Read from suppliers.csv.' },
  { id: 'purchases', kind: 'table', title: 'Purchase history', who: 'Data', method: 'Table lookup', what: 'What was paid and how long delivery took. Prices and lead times come from here. Read from purchases.csv.' },
  { id: 'history', kind: 'table', title: 'Past ITQs', who: 'Data', method: 'Not used yet', what: 'Loaded from itq_history.csv, but no step uses it yet. If past ITQs are stored as free text, this is where vector search could help find similar jobs.' },
  { id: 'ai', kind: 'ai', title: 'AI assistant', who: 'DeepSeek', method: 'Tool calling', what: 'DeepSeek reads the client’s wording, and handles requests in the console by calling the same lookups, search and formulas as tools. Code checks each value it reads against the client’s own words. It supplies no price or test result itself. It needs your own API key.' },
  { id: 'saved', kind: 'planned', title: 'Saved designs', who: 'Planned', method: 'Browser storage', what: 'Designs will be kept in this browser and exported as files, so you can return to one or pass it on.' },
  { id: 'arena', kind: 'planned', title: 'Drivable arena', who: 'Planned', method: 'Simulation', what: 'You will drive the finished design around a harbour and see how it handles.' },
  { id: 'send', kind: 'planned', title: 'Send ITQs', who: 'Planned', method: 'Phase 2', what: 'Drafts will go to suppliers only after a person approves them. Today they can only be downloaded.' },
];
export const STOPS = NODES.filter((n) => n.kind === 'step').map((n) => n.id as StopId);

export const EDGES: [NodeId, NodeId][] = [
  ['spec', 'read'], ['read', 'design'], ['data', 'design'], ['design', 'review'], ['review', 'test'], ['test', 'procure'],
  ['parts', 'data'], ['compat', 'data'], ['stock', 'data'], ['suppliers', 'data'], ['purchases', 'data'], ['suppliers', 'procure'], ['purchases', 'procure'],
  ['ai', 'read'], ['ai', 'review'], ['review', 'saved'], ['test', 'arena'], ['procure', 'send'],
];

const ASK = ['bollardPull', 'speed', 'endurance', 'loadPct', 'chargeTime', 'lengthMin', 'lengthMax', 'crew', 'winchBrake', 'budget', 'deliveryBy'] as const;
/** Requirements the project manager still has to settle. */
export const openQuestions = (r: Requirements) => ASK.filter((k) => r[k].candidates || (k === 'budget' && r[k].value === null)).length;

export interface FlowInput {
  cat: Catalogue; req: Requirements | null; file: string | null; busy: boolean; stale: boolean;
  result: BuildResult | null; design: Design; preset: PresetName | null; ev: Evaluation | null;
  drafts: number; itqOpened: boolean; ai: boolean; toolCalls: number;
}
export type Status = Record<NodeId, { state: State; text: string }>;
const n = (x: number, one: string, many = `${one}s`) => `${x.toLocaleString('en-US')} ${x === 1 ? one : many}`;

/** What every node on the map shows, taken only from the app's current state. */
export function flowStatus(f: FlowInput): Status {
  const c = f.cat.counts, ready = !!f.req && !!f.ev && Object.values(f.design).some(Boolean), asks = f.req ? openQuestions(f.req) : 0;
  const usable = f.cat.parts.filter((p) => p.source !== 'none').length, fails = f.ev?.tests.filter((t) => t.pass === false).length ?? 0, judged = f.ev?.tests.filter((t) => t.pass !== null).length ?? 0;
  const wait = { state: 'waiting', text: 'Waiting' } as const, planned = { state: 'planned', text: 'Not built yet' } as const;
  const rows = (k: number, one: string, many?: string) => ({ state: 'done' as const, text: n(k, one, many) });
  return {
    spec: f.req ? { state: 'done', text: f.file ?? 'Loaded' } : { state: 'now', text: 'Drop a file to start' },
    read: !f.req ? wait : asks ? { state: 'warn', text: `${n(asks, 'answer')} needed` } : { state: 'done', text: 'Nothing left to confirm' },
    data: { state: 'done', text: `${usable} of ${f.cat.parts.length} parts` },
    design: f.busy ? { state: 'now', text: 'Working' } : !f.result || !f.req ? wait : f.stale ? { state: 'warn', text: 'Needs a rebuild' } : f.result.presets.some((p) => p.evaluation.feasible) ? { state: 'done', text: n(f.result.presets.length, 'design') } : { state: 'bad', text: 'No design fits' },
    review: !ready ? wait : { state: f.itqOpened ? 'done' : 'now', text: f.preset ?? 'Your edited design' },
    test: !ready ? wait : fails ? { state: 'bad', text: `${fails} of ${judged} fail` } : { state: 'done', text: judged ? `${judged} of ${judged} pass` : 'No limits stated' },
    procure: !ready ? wait : { state: f.itqOpened ? 'done' : 'now', text: f.itqOpened ? `${n(f.drafts, 'draft')} opened` : `${n(f.drafts, 'draft')} ready` },
    parts: rows(c.parts + c.hulls + c.slots, 'row'), compat: rows(c.compatibility, 'rule'), stock: rows(c.inventory, 'row'), suppliers: rows(c.suppliers, 'supplier'), purchases: rows(c.purchases, 'order'),
    history: { state: 'unused', text: `${n(c.itq_history, 'row')}, unused` },
    ai: f.ai ? { state: 'done', text: f.toolCalls ? n(f.toolCalls, 'tool call') : 'On' } : { state: 'off', text: 'Off' }, saved: planned, arena: planned, send: planned,
  };
}
