/** Prices are US$ per million tokens at DeepSeek's peak rate. Off-peak is half, so estimates are an upper limit. */
export const MODELS = [
  { id: 'deepseek-flash', name: 'DeepSeek Flash', note: 'newest and cheapest', hit: 0.006, miss: 0.3, output: 1.2 },
  { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', note: 'larger, costs more', hit: 0.044, miss: 1.32, output: 3.96 },
] as const;
export type ModelId = (typeof MODELS)[number]['id'];

export interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; reasoning_content?: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };
export type Answer = Extract<Message, { role: 'assistant' }>;
export interface Request {
  messages: Message[];
  tools?: { type: 'function'; function: { name: string; description: string; parameters: object } }[];
  tool_choice?: 'none' | 'auto';
  response_format?: { type: 'json_object' };
}
interface Completion {
  choices: { finish_reason: string; message: Answer }[];
  usage?: { prompt_cache_hit_tokens?: number; prompt_cache_miss_tokens?: number; completion_tokens?: number };
}

const URL = 'https://api.deepseek.com', TIMEOUT = 120_000;
export class AiError extends Error { constructor(message: string, public status?: number) { super(message); } }

const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((done, fail) => {
  const stop = () => { clearTimeout(t); fail(signal!.reason); }, t = setTimeout(() => { signal?.removeEventListener('abort', stop); done(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

/** One user's connection. The key lives in this object only: it is never stored, logged or put in a URL. */
export class Ai {
  /** Upper estimate from token counts at list price. */
  spentUsd = 0;
  #key: string;
  constructor(key: string, public model: ModelId = MODELS[0].id, private retries = 2, private send: typeof fetch = (...a) => fetch(...a)) { this.#key = key; }

  private async call<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
    if (!/^[\x21-\x7e]+$/.test(this.#key)) throw new AiError('The API key was not accepted.', 401);
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      let problem: AiError;
      try {
        const limit = AbortSignal.timeout(TIMEOUT);
        const res = await this.send(URL + path, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${this.#key}`, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body), signal: signal ? AbortSignal.any([signal, limit]) : limit });
        if (res.ok) return (await res.json()) as T;
        const said = await res.json().then((j: { error?: { message?: string } }) => j.error?.message, () => undefined);
        problem = new AiError(said ?? `error ${res.status}`, res.status);
        if (res.status !== 429 && res.status < 500) throw problem;
      } catch (e) {
        if (signal?.aborted) throw signal.reason;
        if (e instanceof AiError) throw e;
        if ((e as Error).name === 'TimeoutError') throw new AiError('DeepSeek took longer than two minutes to answer. Try again.');
        problem = new AiError('unreachable', 0);
      }
      if (attempt >= this.retries) throw problem;
      await pause(1000 * 2 ** attempt, signal);
    }
  }

  /** Free call that confirms the key works and can use the model. */
  async check() {
    const { data } = await this.call<{ data: { id: string }[] }>('/models');
    if (!data.some((m) => m.id === this.model)) throw new AiError('This API key cannot use the selected model.');
  }

  async ask(req: Request, signal?: AbortSignal): Promise<Answer> {
    for (let attempt = 0; ; attempt++) {
      const res = await this.call<Completion>('/chat/completions', { ...req, model: this.model, max_tokens: 32000, thinking: { type: 'enabled' }, reasoning_effort: 'high' }, signal);
      const p = MODELS.find((m) => m.id === this.model)!, u = res.usage ?? {}, { finish_reason: stop, message } = res.choices[0];
      this.spentUsd += ((u.prompt_cache_hit_tokens ?? 0) * p.hit + (u.prompt_cache_miss_tokens ?? 0) * p.miss + (u.completion_tokens ?? 0) * p.output) / 1e6;
      if (stop === 'stop' || stop === 'tool_calls') return message;
      if (stop === 'insufficient_system_resource' && attempt === 0) continue;
      if (stop === 'content_filter') throw new AiError('DeepSeek’s content filter blocked this request.');
      if (stop === 'length') throw new AiError('The answer was too long and was cut off.');
      throw new AiError(`DeepSeek stopped early (${stop}).`);
    }
  }
}

export const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';

export function explain(e: unknown): string {
  const status = e instanceof AiError ? e.status : undefined;
  if (status === undefined) return (e as Error).message;
  if (status === 0) return 'Could not reach DeepSeek. Check the internet connection or company firewall.';
  if (status === 401) return 'The API key was not accepted. Check it was copied in full.';
  if (status === 402) return 'The DeepSeek account has no balance left. Top it up and try again.';
  if (status === 429) return 'The API key has reached its rate limit. Wait a minute and try again.';
  if (status >= 500) return 'DeepSeek is busy or unavailable. Try again shortly.';
  return `DeepSeek refused the request: ${(e as Error).message}`;
}
