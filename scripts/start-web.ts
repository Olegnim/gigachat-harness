/**
 * `pnpm run start:web`: the production Web runner on the fork's own Harness home.
 *
 * This is the same launch vector the root `dsh` script uses, so the served Host
 * runs from source. The wrapper exists for one reason: a source launch must not
 * inherit the installed application's `~/.dsh`, where the two builds would share
 * sessions, credentials, and the `desktop` profile. Arguments are forwarded
 * verbatim to `dsh web`, so `pnpm run start:web --no-open` behaves as before.
 */

import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolveForkHome } from './fork-home.ts'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const { home, explicit } = resolveForkHome()

console.log(`start-web: Harness home ${home}${explicit ? ' (explicit)' : ' (fork default)'}`)

const child = spawn(process.execPath, [
  '--heapsnapshot-near-heap-limit=1',
  '--report-on-fatalerror',
  '--import', 'tsx/esm',
  'apps/cli/src/bin.ts',
  'web',
  ...process.argv.slice(2),
], {
  cwd: repoRoot,
  stdio: 'inherit',
  env: { ...process.env, DSH_HOME: home },
})

// A console signal already reaches the child's process group; only an addressed
// termination needs forwarding.
process.on('SIGTERM', () => { child.kill('SIGTERM') })

child.on('error', (error: unknown) => {
  console.error('start-web: cannot launch dsh web:', error)
  process.exit(1)
})

child.on('exit', (code, signal) => {
  if (signal === 'SIGINT') process.exit(130)
  if (signal !== null) process.exit(1)
  process.exit(code ?? 1)
})
