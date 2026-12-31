import { useEffect, useRef, useState } from 'react';
import { EDGES, NODES, STOPS, type NodeId, type Status, type StopId } from '../workflow';

const W = 1400, H = 560, NW = 190, NH = 92, col = (i: number) => 15 + i * 236;
/** Top-left corner of each node: data on top, the journey in the middle, planned work below. */
const AT: Record<NodeId, [number, number]> = {
  parts: [col(0), 34], compat: [col(1), 34], stock: [col(2), 34], suppliers: [col(3), 34], purchases: [col(4), 34], history: [col(5), 34],
  data: [col(2), 178],
  spec: [col(0), 312], read: [col(1), 312], design: [col(2), 312], review: [col(3), 312], test: [col(4), 312], procure: [col(5), 312],
  ai: [col(1), 456], saved: [col(3), 456], arena: [col(4), 456], send: [col(5), 456],
};
function wire(a: NodeId, b: NodeId) {
  const [ax, ay] = AT[a], [bx, by] = AT[b];
  if (ay === by) return `M${ax + NW} ${ay + NH / 2}H${bx}`;
  const down = by > ay, x1 = ax + NW / 2, y1 = down ? ay + NH : ay, x2 = bx + NW / 2, y2 = down ? by : by + NH;
  // Long wires turn near their target, so they pass above the nodes in between.
  const bend = b === 'procure' ? 90 : Math.abs(y2 - y1) / 2, s = down ? 1 : -1;
  return `M${x1} ${y1}C${x1} ${y1 + s * bend} ${x2} ${y2 - s * bend} ${x2} ${y2}`;
}
const node = (id: NodeId) => NODES.find((x) => x.id === id)!;

export function WorkflowStrip({ status, open, onOpen, onToggle }: { status: Status; open: NodeId | null; onOpen: (id: StopId) => void; onToggle: () => void }) {
  return <section className="flow" aria-label="Workflow">
    <ol>{STOPS.map((id) => <li key={id}><button data-state={status[id].state} aria-pressed={open === id} onClick={() => onOpen(id)}><i /><b>{node(id).title}</b><small title={status[id].text}>{status[id].text}</small></button></li>)}</ol>
    <button className="ghost" aria-expanded={!!open} onClick={onToggle}>{open ? 'Close map' : 'Open map'}</button>
  </section>;
}

export function WorkflowMap({ status, selected, onSelect, onClose, action, ai, toolCalls }: { ai: boolean; toolCalls: number; status: Status; selected: NodeId; onSelect: (id: NodeId) => void; onClose: () => void; action?: { label: string; run: () => void } }) {
  const box = useRef<HTMLDivElement>(null), [scale, setScale] = useState(1);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setScale(Math.max(0.8, Math.min(e.contentRect.width / W, e.contentRect.height / H))));
    ro.observe(box.current!); return () => ro.disconnect();
  }, []);
  const i = STOPS.indexOf(selected as StopId), n = node(selected), linked = new Set(EDGES.filter((e) => e.includes(selected)).flat());
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') onClose();
      const to = e.key === 'ArrowRight' ? STOPS[i + 1] : e.key === 'ArrowLeft' ? STOPS[i - 1] : undefined;
      if (to) { e.preventDefault(); onSelect(to); }
    };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  }, [i, onClose, onSelect]);
  return <section className="map" aria-label="Workflow map">
    <div className="canvas" ref={box}><div style={{ width: W * scale, height: H * scale }}><div className="graph" style={{ width: W, height: H, scale: String(scale) }}>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden>{EDGES.map(([a, b]) => <path key={a + b} d={wire(a, b)} data-on={a === selected || b === selected || undefined} data-planned={node(a).kind === 'planned' || node(b).kind === 'planned' || undefined} />)}</svg>
      <h3 style={{ top: 6 }}>Data sources</h3><h3 style={{ top: 284 }}>Your journey</h3><h3 style={{ top: 456 }}>AI and what’s next</h3>
      {NODES.map((x) => <button key={x.id} className="node" data-kind={x.kind} data-state={status[x.id].state} data-linked={linked.has(x.id) || undefined} aria-pressed={selected === x.id} style={{ left: AT[x.id][0], top: AT[x.id][1], width: NW, height: NH }} onClick={() => onSelect(x.id)}>
        <span><i />{x.who}</span><b>{x.title}</b><small title={status[x.id].text}>{status[x.id].text}</small><em>{x.id === 'read' && ai ? 'DeepSeek, checked by code' : x.method}</em></button>)}
    </div></div></div>
    <footer>
      <div className="about" aria-live="polite"><h2>{n.title}</h2><p>{n.id === 'read' && ai ? 'DeepSeek finds the requirements in any wording and quotes the client for each one. Code confirms every quote is in the document and converts the units. Anything missing or contradictory comes back to you as a question.' : n.what}</p></div>
      <dl><div><dt>Table lookup</dt><dd>7 tables</dd></div><div><dt>Vector search</dt><dd>None</dd></div><div><dt>AI tool calls</dt><dd>{ai ? toolCalls : 'AI is off'}</dd></div></dl>
      <div className="steps">{action && <button className="primary" onClick={action.run}>{action.label}</button>}<button className="ghost" disabled={i === 0} onClick={() => onSelect(i < 0 ? STOPS[0] : STOPS[i - 1])}>{i < 0 ? 'First step' : 'Previous'}</button><button className="ghost" disabled={i < 0 || i === STOPS.length - 1} onClick={() => onSelect(STOPS[i + 1])}>Next</button></div>
    </footer>
  </section>;
}
