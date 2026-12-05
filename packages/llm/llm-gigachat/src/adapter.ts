/** GigaChat chat-completions adapter: one cancellable request per model call. */

import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { Agent, fetch } from 'undici'
import type { Dispatcher } from 'undici'
import { attributionHeaders, LlmAdapter, LlmError } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions, LlmModelInfo, LlmResolvedModelInfo, PreparedAdapterCall, StreamChunk,
} from '@deepseek-ai/dsh-llm'
import type { ModelEntry, ResolvedOptions } from './config.ts'
import { TokenSource } from './oauth.ts'
import { parseSse } from './sse.ts'
import { serialize } from './serialize.ts'
import { translate } from './translate.ts'
import { providerError } from './transport.ts'

/** Read the client credential this generation names.
 * @param resolved - deployment facts of this generation.
 * @returns the client id and secret, trimmed.
 * @throws LlmError with `MISSING_CREDENTIAL` when either environment variable is unset.
 */
function credentials(resolved: ResolvedOptions): { clientId: string; clientSecret: string } {
  const clientId = process.env[resolved.clientIdEnv]?.trim()
  const clientSecret = process.env[resolved.clientSecretEnv]?.trim()
  if (clientId === undefined || clientId.length === 0 || clientSecret === undefined || clientSecret.length === 0) {
    throw new LlmError(
      `llm-gigachat: set ${resolved.clientIdEnv} and ${resolved.clientSecretEnv} in the launching environment`,
      'MISSING_CREDENTIAL',
    )
  }
  return { clientId, clientSecret }
}

/** Provider adapter over the v1 chat-completions dialect. */
export class GigaChatAdapter extends LlmAdapter {
  private readonly tokens = new TokenSource(() => this.dispatcher())
  private dispatcherAgent: Dispatcher | undefined
  private dispatcherKey: string | undefined

  /**
   * @param resolved - reads the current deployment facts; re-read once per operation.
   */
  constructor(private readonly resolved: () => ResolvedOptions) {
    super()
  }

  /** Transport carrying the trusted certificate chain, rebuilt when `caFile` changes. */
  private dispatcher(): Dispatcher | undefined {
    const caFile = this.resolved().caFile
    if (caFile === undefined) return undefined
    if (this.dispatcherAgent !== undefined && this.dispatcherKey === caFile) return this.dispatcherAgent
    let ca: string
    try {
      ca = readFileSync(caFile, 'utf8')
    } catch (error) {
      throw new LlmError(`llm-gigachat: cannot read caFile ${caFile}`, 'INVALID_REQUEST', { cause: error })
    }
    this.dispatcherAgent = new Agent({ connect: { ca } })
    this.dispatcherKey = caFile
    return this.dispatcherAgent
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
    }
  }

  override providerInfo(provider: string): { id: string; name: string } {
    return { id: provider, name: 'GigaChat' }
  }

  override async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    return this.resolved().models.map(entry => ({
      provider,
      id: entry.id,
      name: entry.name,
      inputModalities: ['text'] as const,
    }))
  }

  override async resolveModel(provider: string, model: string, _signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    const entry = this.entry(model)
    return {
      provider,
      id: entry.id,
      name: entry.name,
      context: { contextWindow: entry.contextWindow },
      defaultMaxTokens: entry.maxTokens,
      inputModalities: ['text'],
    }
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
    const dispatcher = this.dispatcher()
    const client = credentials(resolved)
    const token = await this.tokens.token({
      oauthURL: resolved.oauthURL,
      scope: resolved.scope,
      clientId: client.clientId,
      clientSecret: client.clientSecret,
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
        ...dispatcher === undefined ? {} : { dispatcher },
      })
    } catch (error) {
      if (options.signal?.aborted === true) {
        throw new LlmError('GigaChat request aborted', 'ABORTED', { cause: error })
      }
      throw new LlmError('GigaChat request failed before a response arrived', 'TRANSPORT', { cause: error })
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
    // undici types the body as ReadableStream<any>; the SSE reader only consumes bytes.
    yield* translate(parseSse(response.body as ReadableStream<BufferSource>, options.signal))
  }
}
