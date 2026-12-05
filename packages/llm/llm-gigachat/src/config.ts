/**
 * GigaChat deployment settings: the OAuth client, the endpoint, the advertised
 * catalog, and the transport trust bundle.
 *
 * Credentials are named, never stored: `clientIdEnv` and `clientSecretEnv` hold
 * environment variable names resolved per request, so a profile file carries no
 * secret.
 */

import z from '@deepseek-ai/schemastery'
import { LlmError } from '@deepseek-ai/dsh-llm'

/** Access scope, which selects the tariff family the credential belongs to. */
export type GigaChatScope = 'GIGACHAT_API_PERS' | 'GIGACHAT_API_B2B' | 'GIGACHAT_API_CORP'

/** One advertised model and the capacities the harness needs for it. */
export interface ModelEntry {
  /** Model id sent on the wire. */
  id: string
  /** Selector label; defaults to {@link ModelEntry.id}. */
  name?: string
  /** Combined context capacity in tokens; defaults to {@link Config.defaultContextWindow}. */
  contextWindow?: number
  /** Output cap used when a request omits one; defaults to {@link Config.maxTokens}. */
  maxTokens?: number
  /**
   * Whether this model accepts tool definitions; defaults to true. A model that
   * only formats a tool call without honoring its schema answers best without
   * one, so a deployment can keep such a route tool-free.
   */
  tools?: boolean
}

/** Deployment inputs of the GigaChat route. */
export interface Config {
  /** Environment variable holding the OAuth client id. */
  clientIdEnv: string
  /** Environment variable holding the OAuth client secret. */
  clientSecretEnv: string
  /** Access scope of the credential. */
  scope: string
  /** API root; model requests append `/chat/completions`. */
  baseURL: string
  /** OAuth token endpoint. */
  oauthURL: string
  /** PEM chain trusted in addition to the platform roots, for the НУЦ Минцифры certificates. */
  caFile?: string
  /** Advertised catalog; the GUI selects only from it. */
  models: ModelEntry[]
  /** Capacity fallback for a model entry that declares none. */
  defaultContextWindow: number
  /** Output cap used when neither the request nor the model entry sets one. */
  maxTokens: number
  /** Sampling temperature forwarded when set. */
  temperature?: number
  /** Maximum provider idle time per outstanding stream read. */
  streamIdleTimeoutMs: number
  /**
   * Maximum model requests this route keeps in flight. The credential's tariff
   * allows a fixed number of parallel requests, and the provider answers 429
   * beyond it, so the route queues callers instead.
   */
  maxConcurrentRequests: number
}

/** Validated configuration schema mounted by the loader. */
export const Config = z.object({
  clientIdEnv: z.string().default('GIGACHAT_CLIENT_ID')
    .description('Environment variable holding the OAuth client id.'),
  clientSecretEnv: z.string().default('GIGACHAT_CLIENT_SECRET')
    .description('Environment variable holding the OAuth client secret.'),
  scope: z.string().default('GIGACHAT_API_PERS')
    .description('Access scope: GIGACHAT_API_PERS, GIGACHAT_API_B2B, or GIGACHAT_API_CORP.'),
  baseURL: z.string().default('https://api.giga.chat/v1')
    .description('API root; model requests append /chat/completions.'),
  oauthURL: z.string().default('https://ngw.devices.sberbank.ru:9443/api/v2/oauth')
    .description('OAuth token endpoint.'),
  caFile: z.string()
    .description('PEM chain trusted in addition to the platform roots, for the НУЦ Минцифры certificates.'),
  models: z.array(z.object({
    id: z.string().required(),
    name: z.string(),
    contextWindow: z.natural(),
    maxTokens: z.natural(),
    tools: z.boolean(),
  })).default([
    { id: 'GigaChat-3-Pro', name: 'GigaChat 3 Pro', contextWindow: 128_000, maxTokens: 8_192 },
    { id: 'GigaChat-3-Ultra', name: 'GigaChat 3 Ultra', contextWindow: 128_000, maxTokens: 8_192 },
    { id: 'GigaChat-2-Max', name: 'GigaChat 2 Max', contextWindow: 128_000, maxTokens: 8_192 },
  ]).description('Advertised catalog; the GUI selects only from it.'),
  defaultContextWindow: z.natural().default(128_000)
    .description('Capacity fallback for a model entry that declares none.'),
  maxTokens: z.natural().default(8_192)
    .description('Output cap used when neither the request nor the model entry sets one.'),
  temperature: z.number()
    .description('Sampling temperature forwarded when set.'),
  streamIdleTimeoutMs: z.natural().default(300_000)
    .description('Maximum provider idle time per outstanding stream read.'),
  maxConcurrentRequests: z.natural().default(1)
    .description('Maximum model requests this route keeps in flight; the credential tariff decides the safe value.'),
})

/** Accepted scopes, used to reject a typo at load instead of at request time. */
const SCOPES: readonly GigaChatScope[] = ['GIGACHAT_API_PERS', 'GIGACHAT_API_B2B', 'GIGACHAT_API_CORP']

/** Configuration resolved into the facts one credential and endpoint generation needs. */
export interface ResolvedOptions {
  /** OAuth token endpoint. */
  oauthURL: string
  /** API root without a trailing slash. */
  baseURL: string
  /** Validated access scope. */
  scope: GigaChatScope
  /** Credential reference holding the client id. */
  clientIdEnv: string
  /** Credential reference holding the client secret. */
  clientSecretEnv: string
  /** Trusted PEM chain path, when the deployment supplies one. */
  caFile?: string
  /** Advertised catalog with fallbacks materialized. */
  models: readonly Required<ModelEntry>[]
  /** Output cap for a request that omits one. */
  maxTokens: number
  /** Sampling temperature forwarded when set. */
  temperature?: number
  /** Idle budget of one stream read. */
  streamIdleTimeoutMs: number
  /** Maximum concurrently in-flight requests on this route. */
  maxConcurrentRequests: number
}

/** Read one validated configuration generation.
 * @param config - live plugin configuration.
 * @returns detached deployment facts with catalog fallbacks materialized.
 * @throws LlmError when the scope is not one this adapter speaks.
 */
export function resolveOptions(config: Config): ResolvedOptions {
  const scope = config.scope as GigaChatScope
  if (!SCOPES.includes(scope)) {
    throw new LlmError(`llm-gigachat: unknown scope "${config.scope}"; use ${SCOPES.join(', ')}`, 'INVALID_REQUEST')
  }
  return {
    oauthURL: config.oauthURL,
    baseURL: config.baseURL.replace(/\/+$/u, ''),
    scope,
    clientIdEnv: config.clientIdEnv,
    clientSecretEnv: config.clientSecretEnv,
    ...config.caFile === undefined ? {} : { caFile: config.caFile },
    models: config.models.map(entry => ({
      id: entry.id,
      name: entry.name ?? entry.id,
      contextWindow: entry.contextWindow ?? config.defaultContextWindow,
      maxTokens: entry.maxTokens ?? config.maxTokens,
      tools: entry.tools ?? true,
    })),
    maxTokens: config.maxTokens,
    ...config.temperature === undefined ? {} : { temperature: config.temperature },
    streamIdleTimeoutMs: config.streamIdleTimeoutMs,
    maxConcurrentRequests: config.maxConcurrentRequests,
  }
}
