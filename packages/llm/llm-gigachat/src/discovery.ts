/**
 * Model discovery for the GigaChat route: the catalog the adapter ships, and
 * the subset one credential can actually reach.
 *
 * A request naming only the route answers from {@link GIGACHAT_CATALOG}: that is
 * the list the Models page offers, and it needs no credential. A request
 * carrying an endpoint or a one-shot key asks the provider's `GET /models` and
 * keeps only identifiers the catalog knows, so the page never offers a model
 * this build cannot describe or configure.
 */

import { LlmError } from '@deepseek-ai/dsh-llm'
import type { BuiltinLlmFailureCode, LlmDiscoveredModel, LlmModelDiscoveryRequest } from '@deepseek-ai/dsh-llm'
import type { ResolvedOptions } from './config.ts'
import { GIGACHAT_CATALOG, catalogModelOf } from './catalog.ts'
import type { CatalogModel } from './catalog.ts'
import type { GigaChatCredentials } from './adapter.ts'
import { TokenSource } from './oauth.ts'
import { trustChain } from './trust.ts'

/** Text-only models: the adapter does not wire attachments yet. */
const INPUT_MODALITIES = ['text'] as const

/** One catalog entry as the discovery reply carries it. */
function advertise(entry: CatalogModel): LlmDiscoveredModel {
  return {
    id: entry.id,
    name: entry.name,
    contextWindow: entry.contextWindow,
    maxTokens: entry.maxTokens,
    inputModalities: INPUT_MODALITIES,
  }
}

/** Map a failed listing request onto the LLM failure vocabulary. */
function statusCode(status: number): BuiltinLlmFailureCode {
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 429) return 'RATE_LIMIT'
  return `HTTP_${status}`
}

/** Read the ids a listing disclosed, in its own order and without duplicates. */
function listedIds(payload: unknown): string[] {
  if (typeof payload !== 'object' || payload === null) {
    throw new LlmError('GigaChat model listing is not an object', 'MALFORMED_RESPONSE')
  }
  const data = (payload as { data?: unknown }).data
  if (!Array.isArray(data)) throw new LlmError('GigaChat model listing carries no data array', 'MALFORMED_RESPONSE')
  const ids: string[] = []
  for (const item of data) {
    if (typeof item !== 'object' || item === null) continue
    const record = item as { id?: unknown; type?: unknown }
    // `type` is documented but absent from older answers; anything else is an
    // embedder or a checker, which this chat route cannot use.
    if (record.type !== undefined && record.type !== 'chat') continue
    if (typeof record.id === 'string' && record.id.length > 0) ids.push(record.id)
  }
  return ids
}

/** Dependencies one interrogation needs. */
export interface DiscoveryContext {
  /** The current deployment generation. */
  resolved: ResolvedOptions
  /** Resolves the stored GigaChat credential; called only when the request carries no key. */
  readCredentials: () => Promise<GigaChatCredentials>
  /** Route id this discovery serves. */
  provider: string
}

/**
 * Answer one discovery request.
 * @param request - the draft the Models page interrogates.
 * @param context - deployment generation, token cache, and credential resolver.
 * @param signal - caller cancellation.
 * @returns catalog entries the route ships, narrowed to what the credential may use.
 * @throws LlmError when the endpoint refuses, is unreachable, or answers with an unknown body.
 */
export async function discoverGigaChatModels(
  request: LlmModelDiscoveryRequest,
  context: DiscoveryContext,
  signal?: AbortSignal,
): Promise<LlmDiscoveredModel[]> {
  const key = request.apiKey?.trim() ?? ''
  const baseURL = request.baseURL?.trim().replace(/\/+$/u, '') ?? ''
  // A request that names only the route asks what this build offers. The
  // Models page uses that answer as its editable catalog.
  if (request.provider === context.provider && key.length === 0 && baseURL.length === 0) {
    return GIGACHAT_CATALOG.map(advertise)
  }
  const { resolved } = context
  trustChain(resolved)
  const authorization = key.length > 0 ? key : (await context.readCredentials()).authorization
  // A check is one-shot: a fresh cache keeps it from answering with a token
  // minted for a different credential the page checked earlier.
  const token = await new TokenSource().token({
    oauthURL: resolved.oauthURL,
    scope: resolved.scope,
    authorization,
  }, signal)
  const root = baseURL.length > 0 ? baseURL : resolved.baseURL
  let response: Response
  try {
    response = await fetch(`${root}/models`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token.token}`, accept: 'application/json' },
      ...signal === undefined ? {} : { signal },
    })
  } catch (error) {
    if (signal?.aborted === true) throw new LlmError('GigaChat model listing aborted', 'ABORTED', { cause: error })
    throw new LlmError('GigaChat model listing is unreachable', 'TRANSPORT', { cause: error })
  }
  if (!response.ok) {
    throw new LlmError(`GigaChat model listing failed (${response.status})`, statusCode(response.status), {
      status: response.status,
    })
  }
  const payload: unknown = await response.json()
  const found = new Map<string, CatalogModel>()
  for (const id of listedIds(payload)) {
    const entry = catalogModelOf(id)
    if (entry !== undefined) found.set(entry.id, entry)
  }
  return GIGACHAT_CATALOG.filter(entry => found.has(entry.id)).map(advertise)
}
