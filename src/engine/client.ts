import type { Tables } from '../data/catalogue';
import type { BuildResult, Requirements } from './types';

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const waiting = new Map<number, { resolve: (r: BuildResult) => void; reject: (e: Error) => void }>();
let next = 0, sent: Tables | null = null;
worker.onmessage = (e: MessageEvent<{ id: number; result?: BuildResult; error?: string }>) => {
  const w = waiting.get(e.data.id); waiting.delete(e.data.id);
  if (e.data.result) w?.resolve(e.data.result); else w?.reject(new Error(e.data.error));
};
worker.onerror = (e) => { waiting.forEach((w) => w.reject(new Error(e.message))); waiting.clear(); };

export function build(tables: Tables, req: Requirements): Promise<BuildResult> {
  const id = ++next, fresh = tables !== sent;
  sent = tables;
  return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); worker.postMessage({ id, req, tables: fresh ? tables : undefined }); });
}
