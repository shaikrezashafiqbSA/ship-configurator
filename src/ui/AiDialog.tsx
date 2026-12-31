import { useState } from 'react';
import type { Ai } from '../agent/ai';
import { Dialog } from './Dialogs';

const CHOICES = [['claude-opus-5-6', 'Claude Opus 5.6 (most capable)'], ['claude-sonnet-5-6', 'Claude Sonnet 5.6 (about half the price)']] as const;

export function AiDialog({ ai, onChange, onClose }: { ai: Ai | null; onChange: (ai: Ai | null) => void; onClose: () => void }) {
  const [key, setKey] = useState(''), [model, setModel] = useState<(typeof CHOICES)[number][0]>(ai?.model ?? CHOICES[0][0]);
  const [checking, setChecking] = useState(false), [problem, setProblem] = useState<string | null>(null);
  const connect = async () => {
    setChecking(true); setProblem(null);
    const lib = await import('../agent/ai');
    try { const next = lib.Ai.withKey(key.trim(), model); await next.check(); setKey(''); onChange(next); onClose(); } catch (e) { setProblem(lib.explain(e)); } finally { setChecking(false); }
  };
  return <Dialog title="AI assistant" onClose={onClose}>
    <p className="lead">With AI on, Claude reads client specs in any wording and handles requests in the console. It works through the same parts tables and formulas as the buttons, so it supplies no price or test result itself. Without it, specs and commands are read by fixed rules.</p>
    {ai ? <><p>AI is on, using {CHOICES.find(([id]) => id === ai.model)![1].split(' (')[0]}. Estimated use since you connected: US${ai.spentUsd.toFixed(2)}.</p>
      <footer><button className="ghost" onClick={() => { onChange(null); onClose(); }}>Turn off and forget the key</button></footer></> :
      <form className="aiform" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
        <label>Claude API key<input type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} /></label>
        <label>Model<select value={model} onChange={(e) => setModel(e.target.value as typeof model)}>{CHOICES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        {problem && <div className="errors" role="alert">{problem}</div>}
        <footer><button className="primary" disabled={!key.trim() || checking}>{checking ? 'Checking the key' : 'Turn on AI'}</button></footer>
      </form>}
    <h3>What leaves this browser</h3>
    <ul className="plain"><li>The text of each client spec you import, your console messages, and the part, price and supplier details needed to answer them go to Anthropic, the maker of Claude. Your CSV files are not uploaded.</li><li>The key is kept in this tab’s memory only and is gone when you reload. It is sent only to Anthropic, and use is billed to the key’s owner. Use a key with a low spending limit.</li><li>Do not import a confidential client document unless your company allows it to be sent to Anthropic.</li></ul>
  </Dialog>;
}
