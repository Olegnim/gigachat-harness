/** GigaChat chat-completions adapter: one cancellable request per model call. */

import { randomUUID } from 'node:crypto'
import { attributionHeaders, describeTransportCause, LlmAdapter, LlmError } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions, LlmModelInfo, LlmResolvedModelInfo, PreparedAdapterCall, StreamChunk,
} from '@deepseek-ai/dsh-llm'
import type { ModelEntry, ResolvedOptions } from './config.ts'
import { RequestGate } from './limiter.ts'
import { TokenSource } from './oauth.ts'
import { parseSse } from './sse.ts'
import { serialize } from './serialize.ts'
import { translate } from './translate.ts'
import { trustChain } from './trust.ts'
import { providerError } from './transport.ts'

/** Carry a readable cause chain beside the failure, when the stack left one. */
function transportDiagnostic(error: unknown): { diagnostic?: string } {
  const diagnostic = describeTransportCause(error)
  return diagnostic === undefined ? {} : { diagnostic }
}

/** One resolved OAuth client credential. */
export interface GigaChatCredentials {
  /** Base64 `clientId:clientSecret` value sent as the Basic authorization of the token request. */
  authorization: string
}

/** Provider adapter over the v1 chat-completions dialect. */
export class GigaChatAdapter extends LlmAdapter {
  private readonly tokens = new TokenSource()
  /** Holds callers while the route already runs its tariff's parallel requests. */
  private readonly gate = new RequestGate(() => this.resolved().maxConcurrentRequests)

  /**
   * @param resolved - reads the current deployment facts; re-read once per operation.
   * @param readCredentials - resolves the OAuth client for this call, from the profile
   *   credential store with the launch environment as fallback.
   */
  constructor(
    private readonly resolved: () => ResolvedOptions,
    private readonly readCredentials: () => Promise<GigaChatCredentials>,
  ) {
    super()
  }

  /** Resolve one model entry, falling back to configured capacities for an unlisted id. */
  private entry(model: string): Required<ModelEntry> {
    const found = this.resolved().models.find(candidate => candidate.id === model)
    if (found !== undefined) return found
    const fallback = this.resolved()
    return {
      id: model,
      name: model,
      contextWindow: fallback.models[0]?.contextWindow ?? 128_000,
      maxTokens: fallback.maxTokens,
      tools: true,
    }
  }

  override providerInfo(provider: string): { id: string; name: string } {
    return { id: provider, name: 'GigaChat' }
  }

  override listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve(this.resolved().models.map(entry => ({
      provider,
      id: entry.id,
      name: entry.name,
      inputModalities: ['text'] as const,
    })))
  }

  override resolveModel(provider: string, model: string, _signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    const entry = this.entry(model)
    return Promise.resolve({
      provider,
      id: entry.id,
      name: entry.name,
      context: { contextWindow: entry.contextWindow },
      defaultMaxTokens: entry.maxTokens,
      inputModalities: ['text'],
    })
  }

  override async prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall> {
    return { model: await this.resolveModel(provider, model, signal), stream: options => this.generate(options) }
  }

  stream(options: GenerateOptions<string>): AsyncIterable<StreamChunk> {
    return this.generate(options)
  }

  /** Perform one model call and stream its translated chunks. */
  private async *generate(options: GenerateOptions<string>): AsyncGenerator<StreamChunk> {
    const resolved = this.resolved()
    const model = this.entry(options.model)
    trustChain(resolved)
    await this.gate.acquire(options.signal)
    try {
      const client = await this.readCredentials()
      const token = await this.tokens.token({
        oauthURL: resolved.oauthURL,
        scope: resolved.scope,
        authorization: client.authorization,
      }, options.signal)

      const body = serialize(options, resolved, model)
      let response
      try {
        response = await fetch(`${resolved.baseURL}/chat/completions`, {
          method: 'POST',
          headers: {
            ...attributionHeaders(),
            authorization: `Bearer ${token.token}`,
            'content-type': 'application/json',
            accept: 'text/event-stream',
            'x-request-id': randomUUID(),
            ...options.sessionId === undefined ? {} : { 'x-session-id': String(options.sessionId) },
          },
          body: JSON.stringify(body),
          ...options.signal === undefined ? {} : { signal: options.signal },
        })
      } catch (error) {
        if (options.signal?.aborted === true) {
          throw new LlmError('GigaChat request aborted', 'ABORTED', { cause: error })
        }
        // The message names the provider, not the layer: keep the errno chain so a
        // recorded outage stays diagnosable (DNS vs. refused port vs. TLS).
        throw new LlmError('GigaChat request failed before a response arrived', 'TRANSPORT', {
          cause: error,
          ...transportDiagnostic(error),
        })
      }

      if (!response.ok) {
        const text = await response.text().catch(() => '')
        let parsed: unknown = text
        try {
          parsed = JSON.parse(text)
        } catch (_nonJsonErrorBody) {
          // The provider sometimes answers with plain text; the classifier handles both.
        }
        throw providerError(response.status, parsed, response.headers)
      }

      if (response.body === null) throw new LlmError('GigaChat returned an empty body', 'MALFORMED_RESPONSE')
      yield* translate(parseSse(response.body, options.signal))
    } finally {
      // Released after the stream ends, aborts, or fails: the next queued caller
      // may start as soon as this one stops holding the connection.
      this.gate.release()
    }
  }
}
