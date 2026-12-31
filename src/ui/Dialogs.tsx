import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { draftItqs } from '../engine/itq';
import type { Catalogue, Design, Evaluation, Requirements } from '../engine/types';

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()} aria-label={title}><div className="dialog"><header><h2>{title}</h2><button className="ghost small" onClick={() => ref.current?.close()}>Close</button></header>{children}</div></dialog>;
}

export function download(name: string, text: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function ItqDialog({ cat, design, req, onClose }: { cat: Catalogue; design: Design; req: Requirements; onClose: () => void }) {
  const { drafts, fromStock } = useMemo(() => draftItqs(cat, design, req), [cat, design, req]);
  const [i, setI] = useState(0);
  const d = drafts[i];
  return <Dialog title="ITQ drafts" onClose={onClose}>
    <p className="lead">{drafts.length} drafts, one per supplier. Nothing is sent. {fromStock.length > 0 && `No quote needed for ${fromStock.length} part${fromStock.length > 1 ? 's' : ''} already in the yard: ${fromStock.map((p) => p.name).join('; ')}.`}</p>
    {d ? <div className="itq"><nav>{drafts.map((x, n) => <button key={x.supplier.id} aria-pressed={n === i} onClick={() => setI(n)}><b>{x.supplier.name}</b><small>{x.parts.length} part{x.parts.length > 1 ? 's' : ''} · quality {x.supplier.quality.toFixed(1)}</small></button>)}</nav><pre>{d.text}</pre></div> : <p className="lead">Every part is in the yard.</p>}
    <footer><button className="primary" disabled={!d} onClick={() => download(d.file, d.text)}>Download this draft</button><button className="ghost" disabled={!d} onClick={() => download('ITQ-DRAFTS-all.txt', drafts.map((x) => x.text).join(`\n${'='.repeat(72)}\n\n`))}>Download all in one file</button><button className="ghost" disabled>Send (Phase 2)</button></footer>
  </Dialog>;
}

export function TestsDialog({ ev, onClose }: { ev: Evaluation; onClose: () => void }) {
  return <Dialog title="Virtual tests" onClose={onClose}><p className="lead">Formula estimates. The coefficients are indicative until a naval architect confirms them.</p>
    <div className="scroll"><table className="tests"><thead><tr><th>Test</th><th>Result</th><th>Required</th><th></th><th>Formula and inputs</th></tr></thead><tbody>{ev.tests.map((t) => <tr key={t.id}><td>{t.label}</td><td><b>{t.value}</b></td><td>{t.required}</td><td data-pass={t.pass ?? 'none'}>{t.pass === null ? 'No limit' : t.pass ? 'Pass' : 'Fail'}</td><td>{t.formula}<br /><code>{t.inputs}</code></td></tr>)}</tbody></table></div></Dialog>;
}

export function DataDialog({ cat, custom, problems, onFiles, onReset, onClose }: { cat: Catalogue; custom: string[]; problems: string[]; onFiles: (f: File[]) => void; onReset: () => void; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <Dialog title="Procurement data" onClose={onClose}>
    <p className="lead">The app ships with synthetic data. Replace any table by choosing CSV files with the same names and columns, or by dropping them on the page. Copy data/sample, change a price or stock level, load it, and the design is rebuilt. Files stay in this browser.</p>
    <div className="scroll"><table className="tests"><thead><tr><th>Table</th><th>Rows</th><th>Source</th></tr></thead><tbody>{Object.entries(cat.counts).map(([k, n]) => <tr key={k}><td><code>{k}.csv</code></td><td>{n}</td><td>{custom.includes(k) ? 'Your file' : 'Bundled sample'}</td></tr>)}</tbody></table></div>
    {problems.length > 0 && <div className="errors" role="alert"><b>Nothing was loaded. Fix these first:</b><ul>{problems.slice(0, 12).map((p) => <li key={p}>{p}</li>)}{problems.length > 12 && <li>and {problems.length - 12} more</li>}</ul></div>}
    <input ref={input} type="file" accept=".csv" multiple hidden onChange={(e) => { onFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
    <footer><button className="primary" onClick={() => input.current?.click()}>Choose CSV files</button><button className="ghost" disabled={!custom.length} onClick={onReset}>Back to sample data</button></footer>
  </Dialog>;
}
