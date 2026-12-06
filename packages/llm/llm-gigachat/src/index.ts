/**
 * GigaChat provider plugin: registers the `gigachat` route with the harness LLM
 * service and advertises it to the Models page.
 *
 * The OAuth client is resolved per call from the profile credential store, so a
 * value entered in Settings -> Models reaches the next request without a
 * restart; the launch environment stays the fallback for headless profiles.
 */

import type { Context } from '@deepseek-ai/cordis'
import { credentialRef, isCredentialRefName, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import { LlmError } from '@deepseek-ai/dsh-llm'
import { Config, resolveOptions } from './config.ts'
import { GigaChatAdapter } from './adapter.ts'
import type { GigaChatCredentials } from './adapter.ts'
import { discoverGigaChatModels } from './discovery.ts'

export { Config } from './config.ts'

/** Plugin name in the loader tree. */
export const name = 'llm-gigachat'

/** Services this plugin needs before it mounts. */
export const inject = ['llm']

/** Provider route key a request names with `GenerateOptions.provider`. */
const PROVIDER = 'gigachat'

/**
 * Resolve one credential reference, falling back to the raw environment name a
 * deployment may configure before the reference grammar is applied.
 * @param ctx - plugin context; the credentials service is optional.
 * @param name - configured environment-variable name.
 * @returns the current value, or undefined when nothing supplies it.
 */
async function credentialValue(ctx: Context, name: string): Promise<string | undefined> {
  if (!isCredentialRefName(name)) return process.env[name]
  return resolveCredentialRef(ctx, credentialRef(name))
}

/**
 * Read the OAuth client for one model call.
 *
 * The GigaChat Studio authorization key is the documented credential and the
 * one the Models page stores; a deployment that supplies the client id and
 * secret separately still works, with the key derived from that pair.
 * @param ctx - plugin context.
 * @param resolved - deployment facts naming the credential references.
 * @returns the Basic authorization value of the token request.
 * @throws LlmError with `MISSING_CREDENTIAL` when no source supplies a credential.
 */
async function readCredentials(ctx: Context, resolved: ReturnType<typeof resolveOptions>): Promise<GigaChatCredentials> {
  const authKey = (await credentialValue(ctx, resolved.authKeyEnv))?.trim()
  if (authKey !== undefined && authKey.length > 0) return { authorization: authKey }
  const [clientIdValue, clientSecretValue] = await Promise.all([
    credentialValue(ctx, resolved.clientIdEnv),
    credentialValue(ctx, resolved.clientSecretEnv),
  ])
  const clientId = clientIdValue?.trim()
  const clientSecret = clientSecretValue?.trim()
  if (clientId === undefined || clientId.length === 0 || clientSecret === undefined || clientSecret.length === 0) {
    throw new LlmError(
      `llm-gigachat: set the GigaChat authorization key in Settings -> Models, or ${resolved.clientIdEnv} and ${resolved.clientSecretEnv} in the launching environment`,
      'MISSING_CREDENTIAL',
    )
  }
  return { authorization: Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64') }
}

/**
 * Mount the GigaChat route.
 * @param ctx - plugin context.
 * @param config - validated deployment settings.
 */
export function apply(ctx: Context, config: Config): void {
  // One mount owns one settings section; the loader row id is not needed here.
  const settingsNs = name
  const resolved = (): ReturnType<typeof resolveOptions> => resolveOptions(config)
  // Fail at load on a typo in `scope` rather than on the first model call.
  resolved()

  ctx.llm.registerConfigurableProviders([{
    provider: PROVIDER,
    displayName: 'GigaChat',
    settingsNs,
    settingsPath: [],
    defaultBaseURL: 'https://api.giga.chat/v1',
    nativeAuth: { env: [config.authKeyEnv.get()], oauth: false },
  }])
  ctx.llm.registerAdapter([PROVIDER], new GigaChatAdapter(resolved, () => readCredentials(ctx, resolved())))
  // The Models page asks this route two things: which models it offers (the
  // catalog, no credential needed) and which of them the entered key reaches
  // (`GET /models`). Both answers stay inside the catalog this build ships.
  ctx.llm.registerModelDiscovery(settingsNs, (request, signal) => discoverGigaChatModels(request, {
    resolved: resolved(),
    readCredentials: () => readCredentials(ctx, resolved()),
    provider: PROVIDER,
  }, signal))
}
