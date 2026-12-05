/** Persist one bounded local network snapshot beside a DeepSeek transport failure. */
import { appendFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { captureTransportSnapshot, formatTransportSnapshot } from '@deepseek-ai/dsh-llm'
import type { TransportProbeIo } from '@deepseek-ai/dsh-llm'

/** Log path under the Harness home that receives one line per sampled failure. */
const DIAGNOSTICS_LOG = join('logs', 'transport-diagnostics.log')

/** Overrides for {@link recordTransportSnapshot}. */
export interface RecordTransportSnapshotOptions {
  /** Per-layer deadline in milliseconds; the probe's own default applies when omitted. */
  readonly timeoutMs?: number
  /** Probe IO, for a caller that must not touch the real network. */
  readonly io?: TransportProbeIo
  /** Harness home override; the launching environment's home applies when omitted. */
  readonly home?: string
}

/**
 * Resolve the file that receives transport snapshots.
 * @param home - Harness home; defaults to the launching environment's home.
 * @returns absolute path of the diagnostics log.
 */
export function transportDiagnosticsPath(home: string = resolveDshHome()): string {
  return join(home, DIAGNOSTICS_LOG)
}

/**
 * Sample the local network state beside one transport failure and append one line.
 *
 * The probe is bounded and never throws for a failed layer; only a filesystem
 * failure rejects, which the caller records and drops so a diagnostic can never
 * replace the transport failure it describes.
 * @param host - endpoint host whose request failed.
 * @param port - endpoint port.
 * @param options - probe and destination overrides.
 * @returns the recorded line, also useful in manual runs and tests.
 */
export async function recordTransportSnapshot(
  host: string, port: number, options: RecordTransportSnapshotOptions = {},
): Promise<string> {
  const snapshot = await captureTransportSnapshot({
    host,
    port,
    ...options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs },
    ...options.io === undefined ? {} : { io: options.io },
  })
  const line = formatTransportSnapshot(snapshot)
  const file = transportDiagnosticsPath(options.home)
  await mkdir(dirname(file), { recursive: true })
  await appendFile(file, `${line}\n`, 'utf8')
  return line
}
