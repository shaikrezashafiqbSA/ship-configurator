import Anthropic from '@anthropic-ai/sdk';

export const MODELS = [
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', note: 'most capable', input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', note: 'half the price', input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
] as const;
export type ModelId = (typeof MODELS)[number]['id'];
type Request = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;

export class AiError extends Error {}

/** One user's connection. The key lives in this object only: it is never stored, logged or put in a URL. */
export class Ai {
  /** Estimated from token counts at list price. */
  spentUsd = 0;
  constructor(public client: Anthropic, public model: ModelId = MODELS[0].id) {}

  static withKey(apiKey: string, model: ModelId) {
    // The user types in their own key, so there is no shared secret in the page to expose.
    return new Ai(new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120_000 }), model);
  }

  /** Free call that confirms the key works and can use the model. */
  async check() { await this.client.models.retrieve(this.model); }

  async ask(req: Omit<Request, 'model' | 'max_tokens' | 'betas' | 'fallbacks'>, signal?: AbortSignal): Promise<Anthropic.Beta.Messages.BetaMessage> {
    for (let attempt = 0; ; attempt++) {
      const res = await this.client.beta.messages.create({ ...req, model: this.model, max_tokens: 16000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal });
      const p = MODELS.find((m) => m.id === this.model)!, u = res.usage;
      this.spentUsd += (u.input_tokens * p.input + u.output_tokens * p.output + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / 1e6;
      const stop = res.stop_reason as string;
      if (stop === 'schema_enforcement_failed' && attempt === 0) continue;
      if (stop === 'refusal') throw new AiError('Claude declined this request.');
      if (stop === 'max_tokens') throw new AiError('The answer was too long and was cut off.');
      if (stop !== 'end_turn' && stop !== 'tool_use') throw new AiError(`Claude stopped early (${stop}).`);
      return res;
    }
  }
}

export const isAbort = (e: unknown) => e instanceof Anthropic.APIUserAbortError || (e as Error)?.name === 'AbortError';

export function explain(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'The API key was not accepted. Check it was copied in full.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'This API key is not allowed to use the selected model.';
  if (e instanceof Anthropic.NotFoundError) return 'This API key cannot see the selected model.';
  if (e instanceof Anthropic.RateLimitError) return 'The API key has reached its rate limit. Wait a minute and try again.';
  if (e instanceof Anthropic.APIConnectionError) return 'Could not reach the Claude API. Check the internet connection or company firewall.';
  if (e instanceof Anthropic.InternalServerError) return 'The Claude API is busy or unavailable. Try again shortly.';
  if (e instanceof Anthropic.APIError) return `The Claude API refused the request: ${(e.error as { error?: { message?: string } } | undefined)?.error?.message ?? e.message}`;
  return (e as Error).message;
}
