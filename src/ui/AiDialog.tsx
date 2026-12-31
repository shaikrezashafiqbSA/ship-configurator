import { useState } from 'react';
import type { Ai } from '../agent/ai';
import { MODELS, type ModelId } from '../agent/ai/client';
import { Dialog } from './Dialogs';

export function AiDialog({ ai, onChange, onClose }: { ai: Ai | null; onChange: (ai: Ai | null) => void; onClose: () => void }) {
  const [key, setKey] = useState(''), [model, setModel] = useState<ModelId>(ai?.model ?? MODELS[0].id);
  const [checking, setChecking] = useState(false), [problem, setProblem] = useState<string | null>(null);
  const connect = async () => {
    setChecking(true); setProblem(null);
    const lib = await import('../agent/ai');
    try { const next = new lib.Ai(key.trim(), model); await next.check(); setKey(''); onChange(next); onClose(); } catch (e) { setProblem(lib.explain(e)); } finally { setChecking(false); }
  };
  return <Dialog title="AI assistant" onClose={onClose}>
    <p className="lead">With AI on, DeepSeek reads client specs in any wording and handles requests in the console. It works through the same parts tables and formulas as the buttons, so it supplies no price or test result itself. Without it, specs and commands are read by fixed rules.</p>
    {ai ? <><p>AI is on, using {MODELS.find((m) => m.id === ai.model)!.name}. Use since you connected: at most about US${ai.spentUsd.toFixed(3)}.</p>
      <footer><button className="ghost" onClick={() => { onChange(null); onClose(); }}>Turn off and forget the key</button></footer></> :
      <form className="aiform" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
        <label>DeepSeek API key<input type="password" autoComplete="off" spellCheck={false} placeholder="sk-…" value={key} onChange={(e) => setKey(e.target.value)} /></label>
        <label>Model<select value={model} onChange={(e) => setModel(e.target.value as ModelId)}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.note})</option>)}</select></label>
        {problem && <div className="errors" role="alert">{problem}</div>}
        <footer><button className="primary" disabled={!key.trim() || checking}>{checking ? 'Checking the key' : 'Turn on AI'}</button></footer>
      </form>}
    <h3>What leaves this browser</h3>
    <ul className="plain"><li>The text of each client spec you import, your console messages, and the part, price and supplier details needed to answer them go to DeepSeek, whose privacy policy says it stores data in China. Your CSV files are not uploaded.</li><li>The key is kept in this tab’s memory only and is gone when you reload. It is sent only to DeepSeek, and use is charged to the key owner’s balance.</li><li>Do not import a confidential client document unless your company allows it to be sent to DeepSeek.</li></ul>
  </Dialog>;
}
