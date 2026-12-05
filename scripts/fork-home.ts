/**
 * The Harness home this fork's source launches use.
 *
 * The installed GigaChat Harness and this fork are two builds of one product.
 * Sharing `~/.dsh` puts both on the same session store, credential file,
 * workspace list, and profile tree, so a fork experiment can rewrite state the
 * installed application owns. The packaged desktop shell already resolves its
 * own home (`apps/desktop/src/main.ts`); source launches resolve the same one
 * here unless the caller sets `DSH_HOME` explicitly.
 *
 * The layout matches the desktop shell: `<appData>/GigaChat Harness/home`, where
 * `appData` is the platform's roaming application-data directory.
 */

import { homedir } from 'node:os'
import { join } from 'node:path'

/** Environment variable the Harness itself exports to its own launches. */
export const FORK_HOME_ENV = 'DSH_HOME'
/** Fork-specific override, honored even inside a Harness shell. */
export const FORK_HOME_OVERRIDE_ENV = 'GIGACHAT_HARNESS_HOME'
/** Product directory that holds this fork's home and browser data. */
export const FORK_HOME_PRODUCT = 'GigaChat Harness'

/** One resolved home and whether the caller named it. */
export interface ForkHome {
  /** Absolute home path, or the caller's own `DSH_HOME` value. */
  readonly home: string
  /** Whether `DSH_HOME` supplied the value. */
  readonly explicit: boolean
}

/**
 * Resolve the fork's default home directory for one platform.
 * @param environment - environment supplying the platform's application-data root.
 * @param platform - target platform, defaulting to the running one.
 * @returns the platform-specific default home path.
 */
export function forkHomePath(
  environment: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform === 'win32') {
    return join(environment.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), FORK_HOME_PRODUCT, 'home')
  }
  if (platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', FORK_HOME_PRODUCT, 'home')
  }
  return join(environment.XDG_CONFIG_HOME ?? join(homedir(), '.config'), FORK_HOME_PRODUCT, 'home')
}

/**
 * Whether this process runs inside a Harness model shell.
 *
 * A Harness exports its own `DSH_HOME`, profile, and session id to every command
 * it runs. Launching this fork from such a shell — the usual way while
 * developing it — therefore inherits the installed application's home, which is
 * exactly the sharing this module exists to prevent.
 * @param environment - environment to inspect.
 * @returns whether the Harness shell markers are present.
 */
function insideHarnessShell(environment: NodeJS.ProcessEnv): boolean {
  return environment.DSH_SHELL === '1' && (environment.DSH_SESSION_ID ?? '').length > 0
}

/**
 * Resolve the home one source launch uses.
 *
 * `GIGACHAT_HARNESS_HOME` always wins. `DSH_HOME` is honored only outside a
 * Harness shell, because there it is the caller's own choice rather than a
 * launcher's export. Otherwise the fork's platform default applies.
 * @param environment - environment that may carry either variable.
 * @param platform - target platform, defaulting to the running one.
 * @returns the home to launch with and whether the caller chose it.
 */
export function resolveForkHome(
  environment: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): ForkHome {
  const override = environment[FORK_HOME_OVERRIDE_ENV]?.trim()
  if (override !== undefined && override.length > 0) return { home: override, explicit: true }
  const configured = environment[FORK_HOME_ENV]?.trim()
  if (configured !== undefined && configured.length > 0 && !insideHarnessShell(environment)) {
    return { home: configured, explicit: true }
  }
  return { home: forkHomePath(environment, platform), explicit: false }
}
