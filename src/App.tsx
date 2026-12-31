import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { describeBuild, describeChange, HELP, runCommand } from './agent/chat';
import { parseSpec, unsupported } from './agent/parser';
import { buildCatalogue, DataError, SAMPLE, type TableName, type Tables } from './data/catalogue';
import { extension, readSpec, SPEC_TYPES } from './data/readFile';
import { build } from './engine/client';
import { evaluate, partsOf, sgd, slotNeeded } from './engine/evaluate';
import type { BuildResult, Design, Preset, PresetName, Requirements, SlotId } from './engine/types';
import type { Agent, Ai } from './agent/ai';
import type { Session } from './agent/ai/tools';
import { AiDialog } from './ui/AiDialog';
import { DataDialog, ItqDialog, TestsDialog } from './ui/Dialogs';
import { RequirementsCard } from './ui/RequirementsCard';
import { Shop } from './ui/Shop';
import { DataSummary, PresetSwitch, StatsPanel } from './ui/StatsPanel';
import { WorkflowMap, WorkflowStrip } from './ui/Workflow';
import { draftItqs } from './engine/itq';
import { flowStatus, type NodeId } from './workflow';
import rfqDocx from '../specs/client_rfq_selat_harbour_tug.docx?url';
import rfqPdf from '../specs/client_rfq_selat_harbour_tug.pdf?url';
import emailTxt from '../specs/client_email_kepulauan_tug.txt?url';

import type { Look } from './bay/Bay3D';

const Bay3D = lazy(() => import('./bay/Bay3D'));
const SAMPLES = [
  { name: 'client_rfq_selat_harbour_tug.docx', url: rfqDocx, label: 'Formal RFQ, Word' },
  { name: 'client_rfq_selat_harbour_tug.pdf', url: rfqPdf, label: 'Formal RFQ, PDF' },
  { name: 'client_email_kepulauan_tug.txt', url: emailTxt, label: 'Informal email with gaps' },
];
const sampleCatalogue = buildCatalogue(SAMPLE);
interface Message { who: 'you' | 'agent'; text: string }

type Option = [name: string, on: boolean, pick: () => void, blocked?: string];
const Choice = ({ label, options }: { label: string; options: Option[] }) => <div><span>{label}</span>{options.map(([name, on, pick, blocked]) => <button key={name} aria-pressed={on} disabled={!!blocked} title={blocked} onClick={pick}>{name}</button>)}</div>;

export default function App() {
  const [tables, setTables] = useState<Tables>(SAMPLE);
  const [cat, setCat] = useState(sampleCatalogue);
  const [custom, setCustom] = useState<string[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [req, setReq] = useState<Requirements | null>(null);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [design, setDesign] = useState<Design>({});
  const [preset, setPreset] = useState<PresetName | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [slot, setSlot] = useState<SlotId | null>(null);
  const [dialog, setDialog] = useState<'itq' | 'data' | 'tests' | 'ai' | null>(null);
  const [view, setView] = useState({ explode: false, xray: false });
  const [look, setLook] = useState<Look>({ bow: 'enclosed', bridge: 'wide', sea: false });
  const [buildKey, setBuildKey] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [mapAt, setMapAt] = useState<NodeId | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [itqOpened, setItqOpened] = useState(false);
  const [ai, setAi] = useState<Ai | null>(null);
  const [aiStep, setAiStep] = useState<string | null>(null);
  const [toolCalls, setToolCalls] = useState(0);
  const agent = useRef<Agent | null>(null), stop = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null), log = useRef<HTMLDivElement>(null), run = useRef(0);

  const say = useCallback((text: string, who: Message['who'] = 'agent') => setMessages((m) => [...m, { who, text }]), []);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [messages, aiStep]);

  // Errors show in the bay, which the open map would cover.
  useEffect(() => { if (error) setMapAt(null); }, [error]);
  // Drafts belong to one design, so any change to it means they need preparing again.
  useEffect(() => setItqOpened(false), [design]);
  useEffect(() => { if (dialog === 'itq') setItqOpened(true); }, [dialog]);
  const closeMap = useCallback(() => setMapAt(null), []);

  /** Rebuilds the three presets. Only the latest request is applied. */
  const rebuild = useCallback(async (t: Tables, r: Requirements, keep: PresetName, animate: boolean, intro?: string) => {
    const id = ++run.current;
    setBusy('Designing from available parts');
    try {
      const b = await build(t, r);
      if (id !== run.current) return;
      const p = b.presets.find((x) => x.name === keep) ?? b.presets[0];
      setResult(b); setStale(false); setDesign(p?.design ?? {}); setPreset(p?.name ?? null); if (animate) setBuildKey((k) => k + 1);
      say(`${intro ? `${intro} ` : ''}${describeBuild(b, keep, animate)}`);
    } catch (e) { if (id === run.current) setError(`The design engine stopped: ${(e as Error).message}`); }
    finally { if (id === run.current) setBusy(null); }
  }, [say]);

  const importSpec = useCallback(async (file: File) => {
    stop.current?.abort(); const mine = (stop.current = new AbortController());
    setError(null); setBusy(`Reading ${file.name}`);
    try {
      const text = await readSpec(file);
      let r: Requirements, how = 'Read';
      if (ai) {
        setBusy(`DeepSeek is reading ${file.name}`);
        const lib = await import('./agent/ai');
        try { r = await lib.readWithAi(ai, text, mine.signal); how = 'DeepSeek read'; }
        catch (e) { if (mine.signal.aborted) return; how = `${lib.explain(e).replace(/\.?$/, '.')} Fixed rules were used instead. Read`; r = parseSpec(text); }
      } else r = parseSpec(text);
      if (mine.signal.aborted) return;
      const no = unsupported(r);
      if (no) { setError(no); setBusy(null); return; }
      agent.current = null; setReq(r); setFile(file.name); setSlot(null); setDialog(null);
      const ask = [r.budget.value === null && 'budget', r.loadPct.value === null && r.endurance.value !== null && 'average load (30% assumed)', ...(['bollardPull', 'speed', 'endurance', 'chargeTime', 'lengthMax', 'deliveryBy'] as const).filter((k) => r[k].candidates).map((k) => ({ bollardPull: 'bollard pull', speed: 'speed', endurance: 'endurance', chargeTime: 'charge time', lengthMax: 'length', deliveryBy: 'delivery date' })[k])].filter(Boolean);
      await rebuild(tables, r, 'Balanced', true, `${how} ${file.name}.${ask.length ? ` Please confirm on the card: ${ask.join(', ')}.` : ''}${r.unchecked.length ? ` ${r.unchecked.length} client statement${r.unchecked.length > 1 ? 's are' : ' is'} outside what I can check, listed at the end of the card.` : ''}`);
    } catch (e) { if (mine.signal.aborted) return; setBusy(null); setError(`Could not read ${file.name}. ${(e as Error).message}`); }
  }, [ai, rebuild, tables]);

  const applyTables = useCallback((t: Tables, names: string[]) => {
    try {
      const c = buildCatalogue(t);
      setTables(t); setCat(c); setCustom(names); setProblems([]); setSlot(null);
      if (req) void rebuild(t, req, preset ?? 'Balanced', false, names.length ? `Loaded ${names.map((n) => `${n}.csv`).join(', ')}.` : 'Back to the sample data.');
    } catch (e) { setProblems(e instanceof DataError ? e.problems : [String(e)]); setDialog('data'); }
  }, [preset, rebuild, req]);

  const loadCsvs = useCallback(async (files: File[]) => {
    const next = { ...tables }, names: string[] = [], bad: string[] = [];
    for (const f of files) { const n = f.name.replace(/\.csv$/i, '') as TableName; if (n in SAMPLE) { next[n] = await f.text(); names.push(n); } else bad.push(`${f.name} is not a known table. Expected one of: ${Object.keys(SAMPLE).map((k) => `${k}.csv`).join(', ')}`); }
    if (bad.length) { setProblems(bad); setDialog('data'); return; }
    applyTables(next, [...new Set([...custom, ...names])]);
  }, [applyTables, custom, tables]);

  const take = useCallback((files: File[]) => {
    if (!files.length) return;
    if (aiStep) return setError('DeepSeek is still working on the design. Wait for it to finish, or press Stop.');
    const csv = files.filter((f) => extension(f.name) === 'csv'), specs = files.filter((f) => extension(f.name) !== 'csv');
    if (csv.length && specs.length) return setError('Drop the client spec and the procurement CSV files separately.');
    if (csv.length) return void loadCsvs(csv);
    if (specs.length > 1) return setError('Drop one client spec at a time.');
    void importSpec(specs[0]);
  }, [aiStep, importSpec, loadCsvs]);

  useEffect(() => {
    const isFile = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const over = (e: DragEvent) => { if (isFile(e)) { e.preventDefault(); setDragging(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setDragging(false); };
    const drop = (e: DragEvent) => { if (isFile(e)) { e.preventDefault(); setDragging(false); take([...e.dataTransfer!.files]); } };
    addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', drop);
    return () => { removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop); };
  }, [take]);

  const loadSample = async (s: (typeof SAMPLES)[number]) => { const b = await (await fetch(s.url)).blob(); void importSpec(new File([b], s.name)); };
  const changeReq = (r: Requirements) => { setReq(r); if (preset && !stale) void rebuild(tables, r, preset, false, 'Requirements updated.'); else setStale(true); };
  const pick = (p: Preset) => { setDesign(p.design); setPreset(p.name); };
  const equip = (id: string | undefined) => { if (!slot || !req) return; const next = { ...design, [slot]: id }; say(`${id ? `Fitted ${cat.byId.get(id)!.name}.` : 'Part removed.'} ${describeChange(cat, design, next, req)}`); setDesign(next); setPreset(null); };
  /** Hands the message to DeepSeek. Its tools change a working copy, and the page follows after each step. */
  const askAi = async (text: string, ai: Ai, req: Requirements) => {
    const mine = (stop.current = new AbortController());
    setAiStep('Thinking');
    const s: Session = { cat, req, design, preset, result, openItq: false, build: (r) => build(tables, r) };
    const show = () => { setReq(s.req); setResult(s.result); setDesign(s.design); setPreset(s.preset); };
    const lib = await import('./agent/ai');
    try {
      const turn = await (agent.current ??= new lib.Agent(ai)).run(s, text, (label) => { show(); setAiStep(label); setToolCalls((n) => n + 1); }, mine.signal);
      show(); if (s.req !== req) setStale(false);
      say(turn.reply); if (turn.unbacked.length) say(`Check before using: ${turn.unbacked.join(', ')}. No table or test returned ${turn.unbacked.length > 1 ? 'these figures' : 'this figure'}.`);
      if (s.openItq) setDialog('itq');
    } catch (e) { show(); say(lib.isAbort(e) ? 'Stopped. Any change already made to the design is kept.' : `${lib.explain(e)} Any change already made to the design is kept.`); }
    finally { setAiStep(null); }
  };
  const send = (text: string) => {
    if (!text.trim() || !req || busy || aiStep) return;
    setDraft(''); say(text, 'you');
    if (ai) return void askAi(text, ai, req);
    const r = runCommand(cat, design, req, text);
    if (r.requirements) setReq(r.requirements);
    if (r.rebuild && r.requirements) return void rebuild(tables, r.requirements, preset ?? 'Balanced', false, r.reply);
    if (r.requirements) setStale(true);
    if (r.design) { setDesign(r.design); setPreset(null); }
    say(r.reply); if (r.action === 'itq') setDialog('itq');
  };

  const ev = useMemo(() => (req ? evaluate(cat, design, req) : null), [cat, design, req]);
  const presetEvals = useMemo(() => (req && result ? result.presets.map((p) => evaluate(cat, p.design, req)) : []), [cat, req, result]);
  const parts = useMemo(() => partsOf(cat, design), [cat, design]);
  const ready = !!req && !!ev && parts.length > 0;
  // A forward escort winch works over the bow, so it needs an open foredeck whichever look is chosen.
  const fwdWinch = !!design.winch && !!cat.byId.get(design.winch)?.features.includes('fwd_winch'), bow = fwdWinch ? 'open' : look.bow;
  const drafts = useMemo(() => (req ? draftItqs(cat, design, req).drafts.length : 0), [cat, design, req]);
  const status = flowStatus({ cat, req, file, busy: !!busy, stale, result, design, preset, ev, drafts, itqOpened, ai: !!ai, toolCalls });
  const mapAction = (id: NodeId) => {
    if (id === 'spec') return { label: 'Import client spec', run: () => picker.current?.click() };
    if (['data', 'parts', 'compat', 'stock', 'suppliers', 'purchases', 'history'].includes(id)) return { label: 'Open procurement data', run: () => setDialog('data') };
    if (id === 'ai') return { label: ai ? 'AI settings' : 'Turn on AI', run: () => setDialog('ai') };
    if (!ready) return undefined;
    if (id === 'read') return { label: 'Go to requirements', run: closeMap };
    if (id === 'design' || id === 'review') return { label: 'Go to the ship', run: closeMap };
    if (id === 'test') return { label: 'Show test formulas', run: () => setDialog('tests') };
    if (id === 'procure') return { label: 'Prepare ITQs', run: () => setDialog('itq') };
  };

  return <div className="app" data-ready={ready || undefined}>
    <WorkflowStrip status={status} open={mapAt} onOpen={setMapAt} onToggle={() => setMapAt(mapAt ? null : 'spec')} />
    {mapAt && <WorkflowMap status={status} selected={mapAt} onSelect={setMapAt} onClose={closeMap} action={mapAction(mapAt)} ai={!!ai} toolCalls={toolCalls} />}
    <header className="top">
      <h1>Ship Configurator</h1><span className="yard">Rezamarine Services</span>
      <nav><button className="ghost" onClick={() => picker.current?.click()}>Import client spec</button><button className="ghost" onClick={() => setDialog('data')}>Procurement data{custom.length > 0 && ' (yours)'}</button><button className="ghost" onClick={() => setDialog('ai')}>{ai ? 'AI on' : 'Turn on AI'}</button><button className="primary" disabled={!ready} onClick={() => setDialog('itq')}>Prepare ITQs</button></nav>
      <input ref={picker} type="file" hidden accept={SPEC_TYPES.map((t) => `.${t}`).join(',')} onChange={(e) => { take([...(e.target.files ?? [])]); e.target.value = ''; }} />
    </header>

    <nav className="rail" inert={!!aiStep} aria-label="Ship slots"><h2>Slots</h2>{cat.slots.map((s) => { const p = design[s.id] ? cat.byId.get(design[s.id]!) : undefined, bad = ready && ev!.missing.includes(s.id); return (
      <button key={s.id} disabled={!ready} aria-pressed={slot === s.id} data-bad={bad || undefined} onClick={() => setSlot(slot === s.id ? null : s.id)}><span>{s.name}</span><b title={p?.name}>{p ? p.name : ready ? (bad ? 'Required, empty' : 'Not fitted') : 'Empty'}</b>{p && <small><i data-src={p.source}>{p.source === 'stock' ? 'In yard' : 'To order'}</i>{sgd(p.cost.median * p.qty)}<em>{p.lead} wk</em></small>}</button>); })}</nav>

    <main className="bay" inert={!!aiStep} data-shop={(ready && !!slot) || undefined}>
      <div className="stage"><Suspense fallback={<p className="loading">Opening the bay</p>}><Bay3D cat={cat} design={design} buildKey={buildKey} selected={slot} onSelect={setSlot} {...view} {...look} bow={bow} /></Suspense></div>
      {ready && !slot && <div className="view"><button aria-pressed={view.xray} onClick={() => setView({ ...view, xray: !view.xray })}>See below deck</button><button aria-pressed={view.explode} onClick={() => setView({ ...view, explode: !view.explode })}>Exploded view</button></div>}
      {ready && !slot && <div className="looks" role="group" aria-label="Appearance">
        <Choice label="Bow" options={[['Bulb, enclosed', bow === 'enclosed', () => setLook({ ...look, bow: 'enclosed' }), fwdWinch ? 'The forward winch needs an open foredeck' : undefined], ['Flared, open', bow === 'open', () => setLook({ ...look, bow: 'open' })]]} />
        <Choice label="Bridge" options={[['Wide', look.bridge === 'wide', () => setLook({ ...look, bridge: 'wide' })], ['Tall', look.bridge === 'tower', () => setLook({ ...look, bridge: 'tower' })]]} />
        <Choice label="Setting" options={[['Dry dock', !look.sea, () => setLook({ ...look, sea: false })], ['At sea', look.sea, () => setLook({ ...look, sea: true })]]} />
      </div>}
      {ready && <p className="concept">Concept estimate, not an approved design. Bow and bridge change the look only, not the figures.</p>}
      {!req && <div className="drop"><h2>Drop a client spec here</h2><p>Word, PDF, Markdown or text. The app reads the requirements and designs a tug from the parts you can get.</p><button className="primary" onClick={() => picker.current?.click()}>Choose a file</button>
        <div className="samples"><h3>Or try a sample</h3>{SAMPLES.map((s) => <div key={s.name}><button className="ghost" onClick={() => void loadSample(s)}>{s.label}</button><a href={s.url} download={s.name}>Download</a></div>)}</div></div>}
      {ready && slot && <Shop key={slot} cat={cat} design={design} slot={slot} req={req!} needed={slotNeeded(cat, slot, req!)} onEquip={equip} onRemove={() => equip(undefined)} onClose={() => setSlot(null)} />}
      {busy && <p className="busy" role="status">{busy}</p>}
      {error && <div className="error" role="alert"><p>{error}</p><button className="ghost small" onClick={() => setError(null)}>Dismiss</button></div>}
    </main>

    <section className="stats" inert={!!aiStep} aria-label="Design results">{ready && result ? <><PresetSwitch presets={result.presets} active={preset} evals={presetEvals} onPick={pick} />{!preset && <p className="edited">Your edited design</p>}<StatsPanel ev={ev!} req={req!} parts={parts} onShowTests={() => setDialog('tests')} /></> : <DataSummary cat={cat} onOpen={() => setDialog('data')} />}</section>

    {req && <div className="bottom">
      <RequirementsCard locked={!!aiStep} req={req} onChange={changeReq} stale={stale} onRebuild={() => void rebuild(tables, req, 'Balanced', false)} />
      <section className="console" aria-label="Console"><header><h2>Console</h2><span className="doc">{ai ? 'DeepSeek' : 'Fixed commands'}</span></header><div className="log" ref={log} aria-live="polite">{messages.map((m, i) => <p key={i} data-who={m.who}>{m.text}</p>)}{aiStep && <p className="step">{aiStep}</p>}</div>
        <form onSubmit={(e) => { e.preventDefault(); send(draft); }}><input aria-label="Ask for a change" placeholder={ai ? 'Ask for a change, or ask why' : 'cheaper battery, keep 6 hours endurance'} title={ai ? undefined : HELP} value={draft} onChange={(e) => setDraft(e.target.value)} />{aiStep ? <button type="button" className="ghost" onClick={() => stop.current?.abort()}>Stop</button> : <button className="primary" disabled={!draft.trim() || !!busy}>{ai ? 'Ask' : 'Run'}</button>}</form></section>
    </div>}

    {dragging && <div className="dragging"><p>Drop to design from this spec</p><small>Or drop procurement CSV files to replace the parts data</small></div>}
    {dialog === 'itq' && req && <ItqDialog cat={cat} design={design} req={req} onClose={() => setDialog(null)} />}
    {dialog === 'tests' && ev && <TestsDialog ev={ev} onClose={() => setDialog(null)} />}
    {dialog === 'ai' && <AiDialog ai={ai} onChange={(x) => { stop.current?.abort(); agent.current = null; setAi(x); setToolCalls(0); }} onClose={() => setDialog(null)} />}
    {dialog === 'data' && <DataDialog cat={cat} custom={custom} problems={problems} onFiles={(f) => void loadCsvs(f)} onReset={() => applyTables(SAMPLE, [])} onClose={() => { setDialog(null); setProblems([]); }} />}
  </div>;
}
