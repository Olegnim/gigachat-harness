/**
 * Local network snapshot taken beside a transport failure.
 *
 * A `TRANSPORT` failure says only that the HTTP stack rejected the request, and
 * the adapter's cause chain names the errno but not the state of the machine
 * that produced it. The recorded incidents on Windows share one signature:
 * every attempt dies in 50вЂ“100 ms without an API response, while the system log
 * carries `Tcpip` 4231/4266 вЂ” the ephemeral-port pool was exhausted. This module
 * samples that state in one bounded pass: name resolution, TCP connect, TLS
 * handshake, and, on Windows, the port pool plus recent exhaustion events. Every
 * probe is bounded by a deadline, and a failed probe degrades its own field
 * instead of failing the snapshot.
 *
 * @module @deepseek-ai/dsh-llm/transport-probe
 */

import { execFile } from 'node:child_process'
import { lookup } from 'node:dns/promises'
import { connect as netConnect, isIP, type Socket } from 'node:net'
import { connect as tlsConnect } from 'node:tls'

/** Deadline applied to one probe when the caller names none. */
const DEFAULT_TIMEOUT_MS = 1500
/** First port of the Windows dynamic range. */
const EPHEMERAL_START = 49_152
/** Last port of the Windows dynamic range. */
const EPHEMERAL_END = 65_535
/** Wall time looked back for pool-exhaustion events. */
const EXHAUSTION_WINDOW_MINUTES = 30

/** Outcome of one probed layer. */
export interface TransportProbeLayer {
  /** Whether the layer completed. */
  readonly ok: boolean
  /** Wall time the layer took, in milliseconds. */
  readonly ms: number
  /** Addresses, protocol, or errno code that explains the outcome. */
  readonly detail?: string
}

/** Ephemeral-port pool facts, sampled on Windows. */
export interface TransportPortPool {
  /** Local ports currently held, in the dynamic range. */
  readonly used: number
  /** Size of the dynamic range. */
  readonly limit: number
  /** Ports removed from the range by Windows exclusions. */
  readonly excluded: number
}

/** One bounded local network snapshot. */
export interface TransportSnapshot {
  /** ISO timestamp of the sample. */
  readonly at: string
  /** Endpoint host the failed request targeted. */
  readonly host: string
  /** Endpoint port the failed request targeted. */
  readonly port: number
  /** Name-resolution outcome. */
  readonly dns: TransportProbeLayer
  /** TCP connect outcome. */
  readonly tcp: TransportProbeLayer
  /** TLS handshake outcome; skipped when TCP never connected. */
  readonly tls: TransportProbeLayer
  /** Port-pool facts; absent outside Windows or when the sample failed. */
  readonly pool?: TransportPortPool
  /** Recent `Tcpip` exhaustion events as `id@HH:MM:SS`. */
  readonly exhaustion?: readonly string[]
}

/** Operations the snapshot needs; tests substitute a deterministic recorder. */
export interface TransportProbeIo {
  /** Host platform, so Windows-only samples stay off elsewhere. */
  readonly platform: NodeJS.Platform
  /** Resolve every address of a name. */
  resolve(host: string, timeoutMs: number): Promise<readonly string[]>
  /** Complete a TCP connect, or reject with its error. */
  connect(host: string, port: number, timeoutMs: number): Promise<void>
  /** Complete a TLS handshake, or reject with its error. */
  handshake(host: string, port: number, timeoutMs: number): Promise<{ readonly protocol: string }>
  /** Run one local diagnostic command, resolving with its stdout. */
  run(command: string, args: readonly string[], timeoutMs: number): Promise<{ readonly stdout: string }>
  /** Current wall clock. */
  now(): number
}

/** Options for {@link captureTransportSnapshot}. */
export interface TransportSnapshotOptions {
  /** Endpoint host whose transport failed. */
  readonly host: string
  /** Endpoint port. */
  readonly port: number
  /** Probe IO; the real network and local commands by default. */
  readonly io?: TransportProbeIo
  /** Per-layer deadline in milliseconds. */
  readonly timeoutMs?: number
}

/**
 * Bound a promise with a deadline that reports `ETIMEDOUT`.
 * @param pending - operation to bound.
 * @param timeoutMs - deadline in milliseconds.
 * @returns the operation's result, or its rejection.
 */
function deadline<T>(pending: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(Object.assign(new Error(`timed out after ${String(timeoutMs)} ms`), { code: 'ETIMEDOUT' }))
    }, timeoutMs)
    timer.unref()
    pending.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (error: unknown) => { clearTimeout(timer); reject(toError(error)) },
    )
  })
}

/** Normalize a rejection reason so every probe rejects with an Error. */
function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value))
}

/** Read an error's `code` field as a short token. */
function errorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null) return 'failed'
  const code: unknown = (error as { code?: unknown }).code
  if (typeof code === 'string' && code.length > 0) return code
  const message: unknown = (error as { message?: unknown }).message
  if (typeof message === 'string' && message.length > 0) return message.slice(0, 80)
  return 'failed'
}

/**
 * Wait for one socket event, failing on an error or the deadline.
 * @param socket - socket to await; a TLS socket answers to both events.
 * @param readyEvent - event that completes the probe.
 * @param timeoutMs - deadline in milliseconds.
 * @param timeoutMessage - message used when the deadline fires.
 * @returns completion, or the socket's rejection.
 */
function awaitSocket(
  socket: Socket, readyEvent: 'connect' | 'secureConnect', timeoutMs: number, timeoutMessage: string,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let settled = false
    const fail = (error: unknown): void => {
      if (settled) return
      settled = true
      socket.destroy()
      reject(toError(error))
    }
    socket.setTimeout(timeoutMs, () => {
      fail(Object.assign(new Error(timeoutMessage), { code: 'ETIMEDOUT' }))
    })
    // The override list of `Socket` carries no `secureConnect`; the TLS caller
    // passes the socket that emits it.
    socket.once(readyEvent as 'connect', () => {
      if (settled) return
      settled = true
      socket.setTimeout(0)
      resolve()
    })
    socket.once('error', fail)
  })
}

/** Complete a TCP connect, or reject with the socket's error. */
async function connectTcp(host: string, port: number, timeoutMs: number): Promise<void> {
  const socket = netConnect({ host, port })
  try {
    await awaitSocket(socket, 'connect', timeoutMs, 'connect timed out')
  } finally {
    socket.destroy()
  }
}

/** Complete a TLS handshake, or reject with the socket's error. */
async function handshakeTls(host: string, port: number, timeoutMs: number): Promise<{ readonly protocol: string }> {
  const socket = tlsConnect({
    host,
    port,
    // RFC 6066 forbids an SNI name that is a literal address.
    ...isIP(host) === 0 ? { servername: host } : {},
    rejectUnauthorized: true,
  })
  try {
    await awaitSocket(socket, 'secureConnect', timeoutMs, 'TLS handshake timed out')
    return { protocol: socket.getProtocol() ?? 'unknown' }
  } finally {
    socket.destroy()
  }
}

/** Run one local command to completion, resolving with its stdout. */
function runCommand(command: string, args: readonly string[], timeoutMs: number): Promise<{ readonly stdout: string }> {
  return new Promise((resolve, reject) => {
    execFile(command, [...args], { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      if (error !== null) {
        reject(toError(error))
        return
      }
      resolve({ stdout })
    })
  })
}

/** The real network and local commands. */
const realIo: TransportProbeIo = {
  platform: process.platform,
  resolve: async (host, timeoutMs) => {
    const found = await deadline(lookup(host, { all: true, order: 'verbatim' }), timeoutMs)
    return found.map(entry => entry.address)
  },
  connect: connectTcp,
  handshake: handshakeTls,
  run: runCommand,
  now: () => Date.now(),
}

/**
 * Measure one probe, turning a rejection into its code.
 * @param probe - operation to run.
 * @param describe - detail describing a successful result.
 * @param timeoutMs - deadline used to report a stalled probe.
 * @returns the layer's outcome.
 */
async function measure<T>(
  probe: () => Promise<T>, describe: (value: T) => string | undefined, timeoutMs: number,
): Promise<TransportProbeLayer> {
  const started = Date.now()
  try {
    const detail = describe(await deadline(probe(), timeoutMs))
    return { ok: true, ms: Date.now() - started, ...detail === undefined ? {} : { detail } }
  } catch (error) {
    return { ok: false, ms: Date.now() - started, detail: errorCode(error) }
  }
}

/**
 * Count the local ports a Windows `netstat -ano -p tcp` transcript holds in the
 * dynamic range.
 * @param stdout - the command's stdout.
 * @returns the number of distinct ports in the Windows ephemeral range.
 */
export function parseEphemeralPorts(stdout: string): number {
  const ports = new Set<number>()
  for (const line of stdout.split(/\r?\n/u)) {
    const match = /^\s*TCP\s+\S+:(\d+)\s/u.exec(line)
    if (match === null) continue
    const port = Number(match[1])
    if (port >= EPHEMERAL_START && port <= EPHEMERAL_END) ports.add(port)
  }
  return ports.size
}

/**
 * Sum the ranges a Windows `netsh ... show excludedportrange` transcript lists.
 * @param stdout - the command's stdout.
 * @returns the number of ports removed from the dynamic range.
 */
export function parseExcludedRanges(stdout: string): number {
  let excluded = 0
  for (const line of stdout.split(/\r?\n/u)) {
    const match = /^\s*(\d+)\s+(\d+)\s*\*?\s*$/u.exec(line)
    if (match === null) continue
    const start = Number(match[1])
    const end = Number(match[2])
    if (end >= start) excluded += end - start + 1
  }
  return excluded
}

/**
 * Read the `Tcpip` pool-exhaustion events a PowerShell transcript lists.
 * @param stdout - the command's stdout, one `ISO timestamp eventId` pair per line.
 * @returns `id@HH:MM:SS` tokens, newest first.
 */
export function parseExhaustionEvents(stdout: string): string[] {
  const events: string[] = []
  for (const line of stdout.split(/\r?\n/u)) {
    const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})\s+(4231|4266)$/u.exec(line.trim())
    if (match === null) continue
    events.push(`${match[2] ?? ''}@${(match[1] ?? '').slice(11, 19)}`)
  }
  return events
}

/** Drop a failed optional sample instead of letting it escape. */
const ignoreFailure = (_failure: unknown): undefined => undefined

/** PowerShell that prints recent Tcpip pool-exhaustion events, locale-independently. */
const EXHAUSTION_QUERY = 'Get-WinEvent -FilterHashtable @{LogName=\'System\'; ProviderName=\'Tcpip\';'
  + ` StartTime=(Get-Date).AddMinutes(-${String(EXHAUSTION_WINDOW_MINUTES)})} -ErrorAction SilentlyContinue`
  + ' | Where-Object { $_.Id -eq 4231 -or $_.Id -eq 4266 } | Select-Object -First 5'
  + ' | ForEach-Object { $_.TimeCreated.ToString(\'o\') + \' \' + $_.Id }'

/**
 * Sample the Windows port pool and recent exhaustion events.
 * @param io - probe IO supplying the platform and command runner.
 * @param timeoutMs - deadline for each command.
 * @returns the pool facts, or undefined when the platform is not Windows or the sample failed.
 */
async function sampleWindowsPool(
  io: TransportProbeIo, timeoutMs: number,
): Promise<{ readonly pool?: TransportPortPool; readonly exhaustion?: readonly string[] }> {
  const netstat = await io.run('netstat', ['-ano', '-p', 'tcp'], timeoutMs).catch(ignoreFailure)
  const netsh = netstat === undefined
    ? undefined
    : await io.run('netsh', ['int', 'ipv4', 'show', 'excludedportrange', 'protocol=tcp'], timeoutMs)
      .catch(ignoreFailure)
  // The event log outlives the pool sample, so a missing port count must not
  // drop the evidence that the pool was exhausted.
  const events = await io.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', EXHAUSTION_QUERY], timeoutMs)
    .catch(ignoreFailure)
  return {
    ...netstat === undefined ? {} : {
      pool: {
        used: parseEphemeralPorts(netstat.stdout),
        limit: EPHEMERAL_END - EPHEMERAL_START + 1,
        excluded: netsh === undefined ? 0 : parseExcludedRanges(netsh.stdout),
      },
    },
    ...events === undefined ? {} : { exhaustion: parseExhaustionEvents(events.stdout) },
  }
}

/**
 * Sample the local network state beside one transport failure.
 * @param options - endpoint and probe overrides.
 * @returns the snapshot; probes that fail only degrade their own field.
 */
export async function captureTransportSnapshot(options: TransportSnapshotOptions): Promise<TransportSnapshot> {
  const io = options.io ?? realIo
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const dns = await measure(
    () => io.resolve(options.host, timeoutMs),
    addresses => addresses[0],
    timeoutMs,
  )
  const tcp = dns.ok
    ? await measure(() => io.connect(options.host, options.port, timeoutMs), () => undefined, timeoutMs)
    : { ok: false, ms: 0, detail: 'dns failed' }
  const tls = tcp.ok
    ? await measure(() => io.handshake(options.host, options.port, timeoutMs), value => value.protocol, timeoutMs)
    : { ok: false, ms: 0, detail: 'skipped' }
  const windows = io.platform === 'win32' ? await sampleWindowsPool(io, timeoutMs) : {}
  return {
    at: new Date(io.now()).toISOString(),
    host: options.host,
    port: options.port,
    dns,
    tcp,
    tls,
    ...windows.pool === undefined ? {} : { pool: windows.pool },
    ...windows.exhaustion === undefined ? {} : { exhaustion: windows.exhaustion },
  }
}

/**
 * Render one probe layer as `outcome(detail)(ms)`.
 * @param layer - layer outcome.
 * @returns the compact token used in the snapshot line.
 */
function layerText(layer: TransportProbeLayer): string {
  const outcome = layer.ok ? 'ok' : layer.detail ?? 'failed'
  const detail = layer.ok && layer.detail !== undefined ? `:${layer.detail}` : ''
  return `${outcome}${detail}(${String(layer.ms)}ms)`
}

/**
 * Render one snapshot as a single log line.
 * @param snapshot - sampled snapshot.
 * @returns one line naming the endpoint, each layer, the port pool, and recent exhaustion events.
 */
export function formatTransportSnapshot(snapshot: TransportSnapshot): string {
  const pool = snapshot.pool === undefined
    ? ''
    : ` pool=${String(snapshot.pool.used)}/${String(snapshot.pool.limit)}+excl${String(snapshot.pool.excluded)}`
  const exhaustion = snapshot.exhaustion === undefined || snapshot.exhaustion.length === 0
    ? ''
    : ` recent=${snapshot.exhaustion.join(',')}`
  const verdict = snapshot.tcp.ok && snapshot.tls.ok ? 'NET' : 'TRANSPORT'
  return `${snapshot.at} ${verdict} ${snapshot.host}:${String(snapshot.port)}`
    + ` dns=${layerText(snapshot.dns)} tcp=${layerText(snapshot.tcp)} tls=${layerText(snapshot.tls)}`
    + `${pool}${exhaustion}`
}
