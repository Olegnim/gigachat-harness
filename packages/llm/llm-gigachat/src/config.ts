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
import type { Volatile } from '@deepseek-ai/cordis'
import { GIGACHAT_CATALOG } from './catalog.ts'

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

/** Deployment inputs of the GigaChat route.
 *
 * Every field is volatile: the Models page edits them through the settings
 * form, and the adapter re-reads the resolved generation before each request,
 * so a saved change applies without remounting the route.
 */
export interface Config {
  /** Credential reference holding the GigaChat Studio authorization key (base64 `clientId:clientSecret`). */
  authKeyEnv: Volatile<string>
  /** Environment variable holding the OAuth client id. */
  clientIdEnv: Volatile<string>
  /** Environment variable holding the OAuth client secret. */
  clientSecretEnv: Volatile<string>
  /** Access scope of the credential. */
  scope: Volatile<string>
  /** API root; model requests append `/chat/completions`. */
  baseURL: Volatile<string>
  /** OAuth token endpoint. */
  oauthURL: Volatile<string>
  /** PEM chain trusted in addition to the platform roots, for the НУЦ Минцифры certificates. */
  caFile: Volatile<string | undefined>
  /**
   * Whether to trust the bundled НУЦ Минцифры chain. A fresh install needs it:
   * Node reads its own roots, not the OS store. A deployment whose chain moved
   * on supplies the newer one through `caFile`.
   */
  trustRussianRoots: Volatile<boolean>
  /** Advertised catalog; the GUI selects only from it. */
  models: Volatile<ModelEntry[]>
  /** Capacity fallback for a model entry that declares none. */
  defaultContextWindow: Volatile<number>
  /** Output cap used when neither the request nor the model entry sets one. */
  maxTokens: Volatile<number>
  /** Sampling temperature forwarded when set. */
  temperature: Volatile<number | undefined>
  /** Maximum provider idle time per outstanding stream read. */
  streamIdleTimeoutMs: Volatile<number>
  /**
   * Maximum model requests this route keeps in flight. The credential's tariff
   * allows a fixed number of parallel requests, and the provider answers 429
   * beyond it, so the route queues callers instead.
   */
  maxConcurrentRequests: Volatile<number>
}

/** Validated configuration schema mounted by the loader. */
export const Config = z.object({
  authKeyEnv: z.string().default('GIGACHAT_API_KEY').volatile()
    .description('Credential reference holding the GigaChat Studio authorization key; the Models page stores the key under this name.'),
  clientIdEnv: z.string().default('GIGACHAT_CLIENT_ID').volatile()
    .description('Environment variable holding the OAuth client id.'),
  clientSecretEnv: z.string().default('GIGACHAT_CLIENT_SECRET').volatile()
    .description('Environment variable holding the OAuth client secret.'),
  scope: z.string().default('GIGACHAT_API_PERS').volatile()
    .description('Access scope: GIGACHAT_API_PERS, GIGACHAT_API_B2B, or GIGACHAT_API_CORP.'),
  baseURL: z.string().default('https://api.giga.chat/v1').volatile()
    .description('API root; model requests append /chat/completions.'),
  oauthURL: z.string().default('https://ngw.devices.sberbank.ru:9443/api/v2/oauth').volatile()
    .description('OAuth token endpoint.'),
  caFile: z.string().volatile()
    .description('PEM chain trusted in addition to the platform roots, for the НУЦ Минцифры certificates.'),
  trustRussianRoots: z.boolean().default(true).volatile()
    .description('Trust the bundled НУЦ Минцифры chain; point caFile at a newer one when the ministry rotates it.'),
  models: z.array(z.object({
    id: z.string().required(),
    name: z.string(),
    contextWindow: z.natural(),
    maxTokens: z.natural(),
    tools: z.boolean(),
  })).default(GIGACHAT_CATALOG.map(({ id, name, contextWindow, maxTokens }) => ({
    id,
    name,
    contextWindow,
    maxTokens,
  }))).volatile().description('Advertised catalog; the GUI selects only from it.'),
  defaultContextWindow: z.natural().default(128_000).volatile()
    .description('Capacity fallback for a model entry that declares none.'),
  maxTokens: z.natural().default(8_192).volatile()
    .description('Output cap used when neither the request nor the model entry sets one.'),
  temperature: z.number().volatile()
    .description('Sampling temperature forwarded when set.'),
  streamIdleTimeoutMs: z.natural().default(300_000).volatile()
    .description('Maximum provider idle time per outstanding stream read.'),
  maxConcurrentRequests: z.natural().default(1).volatile()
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
  /** Credential reference holding the GigaChat Studio authorization key. */
  authKeyEnv: string
  /** Credential reference holding the client id. */
  clientIdEnv: string
  /** Credential reference holding the client secret. */
  clientSecretEnv: string
  /** Trusted PEM chain path, when the deployment supplies one. */
  caFile?: string
  /** Whether the bundled НУЦ Минцифры chain is trusted. */
  trustRussianRoots: boolean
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
  const scope = config.scope.get() as GigaChatScope
  if (!SCOPES.includes(scope)) {
    throw new LlmError(`llm-gigachat: unknown scope "${config.scope.get()}"; use ${SCOPES.join(', ')}`, 'INVALID_REQUEST')
  }
  const caFile = config.caFile.get()
  const temperature = config.temperature.get()
  return {
    oauthURL: config.oauthURL.get(),
    baseURL: config.baseURL.get().replace(/\/+$/u, ''),
    scope,
    authKeyEnv: config.authKeyEnv.get(),
    clientIdEnv: config.clientIdEnv.get(),
    clientSecretEnv: config.clientSecretEnv.get(),
    ...caFile === undefined ? {} : { caFile },
    trustRussianRoots: config.trustRussianRoots.get(),
    models: config.models.get().map(entry => ({
      id: entry.id,
      name: entry.name ?? entry.id,
      contextWindow: entry.contextWindow ?? config.defaultContextWindow.get(),
      maxTokens: entry.maxTokens ?? config.maxTokens.get(),
      tools: entry.tools ?? true,
    })),
    maxTokens: config.maxTokens.get(),
    ...temperature === undefined ? {} : { temperature },
    streamIdleTimeoutMs: config.streamIdleTimeoutMs.get(),
    maxConcurrentRequests: config.maxConcurrentRequests.get(),
  }
}
