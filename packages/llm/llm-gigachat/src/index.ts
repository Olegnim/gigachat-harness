/**
 * GigaChat provider plugin: registers the `gigachat` route with the harness LLM
 * service and advertises it to the Models page.
 */

import type { Context } from '@deepseek-ai/cordis'
import { Config, resolveOptions } from './config.ts'
import { GigaChatAdapter } from './adapter.ts'

export { Config } from './config.ts'

/** Plugin name in the loader tree. */
export const name = 'llm-gigachat'

/** Services this plugin needs before it mounts. */
export const inject = ['llm']

/** Provider route key a request names with `GenerateOptions.provider`. */
const PROVIDER = 'gigachat'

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
    nativeAuth: { env: [config.clientIdEnv, config.clientSecretEnv], oauth: false },
  }])
  ctx.llm.registerAdapter([PROVIDER], new GigaChatAdapter(resolved))
}
