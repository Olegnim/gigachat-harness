/**
 * `pnpm run diagnose:network`: sample the local network state the way a failed
 * model turn sees it.
 *
 * A `TRANSPORT` failure records no cause in a released DeepSeek Harness, and the
 * interesting evidence — an exhausted ephemeral-port pool — is visible only in
 * the Windows system log and only for a while. This command reproduces the
 * probe the fork records automatically on a transport failure: name resolution,
 * TCP connect, TLS handshake, the Windows port pool, and recent `Tcpip`
 * 4231/4266 events, printed as one line.
 *
 * Usage: `pnpm run diagnose:network [--host <name>] [--port <number>]
 * [--timeout <ms>] [--json]`. The endpoint defaults to `$DEEPSEEK_BASE_URL`, or
 * the public API when that is unset. The exit code is 0 only when the TCP
 * connection and the TLS handshake both complete.
 */

import { parseArgs } from 'node:util'
import { captureTransportSnapshot, formatTransportSnapshot } from '../packages/llm/llm/src/transport-probe.ts'

/** Public endpoint used when the environment names none. */
const DEFAULT_BASE_URL = 'https://api.deepseek.com'

/** Usage line shared by help and rejected arguments. */
const USAGE = 'usage: pnpm run diagnose:network [--host <name>] [--port <number>] [--timeout <ms>] [--json]'

/** Endpoint one base URL addresses. */
interface Endpoint {
  /** Endpoint host. */
  readonly host: string
  /** Endpoint port. */
  readonly port: number
}

/** Resolved command line. */
interface CommandLine {
  /** Endpoint to probe. */
  readonly endpoint: Endpoint
  /** Per-layer deadline in milliseconds. */
  readonly timeoutMs?: number
  /** Print the structured snapshot instead of the one-line form. */
  readonly json: boolean
}

/**
 * Resolve the endpoint to probe from a base URL.
 * @param raw - base URL, or undefined for the public default.
 * @returns its host and port, with the protocol's default port filled in.
 */
function endpointOf(raw: string | undefined): Endpoint {
  const url = new URL(raw ?? DEFAULT_BASE_URL)
  return {
    host: url.hostname,
    port: url.port === '' ? url.protocol === 'https:' ? 443 : 80 : Number(url.port),
  }
}

/**
 * Read the command line.
 * @param argv - arguments after the script name.
 * @returns probe options and output mode.
 * @throws Error when an argument is malformed.
 */
function parseCommandLine(argv: readonly string[]): CommandLine | null {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      host: { type: 'string' },
      port: { type: 'string' },
      timeout: { type: 'string' },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false, short: 'h' },
    },
    allowPositionals: false,
  })
  if (values.help) return null
  const base = endpointOf(process.env.DEEPSEEK_BASE_URL)
  const port = values.port === undefined ? base.port : Number(values.port)
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error(`invalid --port: ${values.port ?? ''}`)
  const timeoutMs = values.timeout === undefined ? undefined : Number(values.timeout)
  if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
    throw new Error(`invalid --timeout: ${values.timeout ?? ''}`)
  }
  return {
    endpoint: { host: values.host ?? base.host, port },
    ...timeoutMs === undefined ? {} : { timeoutMs },
    json: values.json,
  }
}

/**
 * Probe once and print the result.
 * @param argv - arguments after the script name.
 * @returns the process exit code: 0 when TCP and TLS completed, 1 otherwise, 2 for a rejected command line.
 */
async function main(argv: readonly string[]): Promise<number> {
  let options: CommandLine | null
  try {
    options = parseCommandLine(argv)
  } catch (error) {
    console.error('diagnose:network:', error instanceof Error ? error.message : error)
    console.error(USAGE)
    return 2
  }
  if (options === null) {
    console.log(USAGE)
    return 0
  }
  const snapshot = await captureTransportSnapshot({
    host: options.endpoint.host,
    port: options.endpoint.port,
    ...options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs },
  })
  if (options.json) {
    console.log(JSON.stringify(snapshot, null, 2))
  } else {
    console.log(formatTransportSnapshot(snapshot))
    if (!snapshot.tcp.ok) {
      console.error('diagnose:network: the TCP connection failed locally or on the path; check the tunnel client,'
        + ' `netsh int ipv4 show excludedportrange protocol=tcp`, and recent Tcpip 4231/4266 events')
    } else if (!snapshot.tls.ok) {
      console.error('diagnose:network: TCP connected but the TLS handshake failed; check interception, the CA store,'
        + ' and NODE_EXTRA_CA_CERTS')
    }
  }
  return snapshot.tcp.ok && snapshot.tls.ok ? 0 : 1
}

void main(process.argv.slice(2)).then(
  (code) => { process.exit(code) },
  (error: unknown) => {
    console.error('diagnose:network:', error)
    process.exit(1)
  },
)
