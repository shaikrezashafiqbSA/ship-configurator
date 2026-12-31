import { useMemo, useState } from 'react';
import { evaluate, sgd } from '../engine/evaluate';
import { listOptions } from '../engine/select';
import type { Catalogue, Design, Requirements, SlotId, Totals } from '../engine/types';

const DELTAS: [keyof Totals, string, number, string, 1 | -1][] = [['bollardPull', 'pull', 1, 't', 1], ['speed', 'speed', 1, 'kn', 1], ['endurance', 'endur.', 1, 'h', 1], ['charge', 'charge', 2, 'h', -1], ['co2', 'CO2', 0, 'kg/h', -1]];

export function Shop({ cat, design, slot, req, needed, onEquip, onRemove, onClose }: { cat: Catalogue; design: Design; slot: SlotId; req: Requirements; needed: boolean; onEquip: (id: string) => void; onRemove: () => void; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const options = useMemo(() => listOptions(cat, design, slot, req), [cat, design, slot, req]);
  const now = useMemo(() => evaluate(cat, design, req), [cat, design, req]);
  const info = cat.slots.find((s) => s.id === slot)!;
  return <aside className="shop" aria-label={`Parts for ${info.name}`}>
    <header><h2>{info.name}</h2><span>{info.qty > 1 ? `${info.qty} per ship. ` : ''}{options.filter((o) => !o.blocked).length} of {options.length} parts can be installed</span><button className="ghost small" onClick={onClose}>Close</button></header>
    <div className="shop-list">{options.map(({ part: p, evaluation: ev, blocked, current }) => {
      const breaks = ev.checks.filter((c) => !c.ok && now.checks.find((n) => n.id === c.id)?.ok !== false);
      const dc = ev.totals.cost - now.totals.cost;
      return <article key={p.id} data-current={current || undefined} data-blocked={!!blocked || undefined}>
        <div className="offer">
          <h3>{p.name}</h3>
          <p className="meta"><b data-src={p.source}>{p.source === 'stock' ? `In yard: ${p.stock!.qty} at ${p.stock!.location}` : p.source === 'supplier' ? `${p.suppliers.length} supplier${p.suppliers.length > 1 ? 's' : ''}` : 'Unavailable'}</b>{p.source !== 'none' && <span>{p.lead} wk</span>}<span>Quality {p.quality.toFixed(1)}</span><span>Warranty {p.warranty} yr</span></p>
          <p className="price">{p.cost.fromCatalogue ? <><b>{sgd(p.cost.median)}</b> catalogue price, {p.cost.purchases === 0 ? 'never purchased' : `only ${p.cost.purchases} past purchase${p.cost.purchases > 1 ? 's' : ''}`}</> : <>{sgd(p.cost.low)} · <b>{sgd(p.cost.median)}</b> · {sgd(p.cost.high)}</>}{p.qty > 1 && ' each'}</p>
          {blocked ? <p className="why">{blocked}.</p> : !current && <p className="deltas">
            <span data-good={dc < 0 || undefined} data-bad={dc > 0 || undefined}>{Math.abs(dc) < 500 ? 'same cost' : `${dc > 0 ? '+' : '−'}${sgd(Math.abs(dc))}`}</span>
            {DELTAS.map(([k, l, n, u, dir]) => { const d = Number((ev.totals[k] - now.totals[k]).toFixed(n)); return d ? <span key={k} data-good={d * dir > 0 || undefined} data-bad={d * dir < 0 || undefined}>{l} {d > 0 ? '+' : '−'}{Math.abs(d).toFixed(n)} {u}</span> : null; })}</p>}
          {!blocked && !current && breaks.map((b) => <p className="why" key={b.id}>{b.reason}.</p>)}
          {p.cost.purchases > 0 && <button className="link" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'Hide' : 'Show'} {p.cost.purchases} past purchase{p.cost.purchases > 1 ? 's' : ''}</button>}
          {open === p.id && <table><thead><tr><th>PO</th><th>Date</th><th>Supplier</th><th>Unit price</th><th>Lead</th></tr></thead><tbody>{cat.purchases.filter((x) => x.partId === p.id).toReversed().map((x) => { const s = cat.suppliers.find((q) => q.id === x.supplierId)!; return <tr key={x.po}><td>{x.po}</td><td>{x.date}</td><td>{s.name}{s.active ? '' : ' (suspended)'}</td><td>{sgd(x.price)}</td><td>{x.leadWeeks} wk</td></tr>; })}</tbody></table>}
        </div>
        {current ? <div className="act"><span className="fitted">Fitted</span>{!needed && <button className="ghost small" onClick={onRemove}>Remove</button>}</div> : <button className="primary small" disabled={!!blocked} onClick={() => onEquip(p.id)}>Equip</button>}
      </article>;
    })}</div>
  </aside>;
}
