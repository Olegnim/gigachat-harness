/**
 * The recorded transport snapshot: one line appended under the Harness home,
 * carrying the layer that refused so a later reading does not need the machine.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { TransportProbeIo } from '@deepseek-ai/dsh-llm'
import { recordTransportSnapshot, transportDiagnosticsPath } from '../src/transport-snapshot.ts'

const homes: string[] = []

afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

/** A probe IO where the name resolves and the connect is refused. */
function refusedIo(): TransportProbeIo {
  return {
    platform: 'linux',
    resolve: async () => ['3.173.21.63'],
    connect: async () => { throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }) },
    handshake: async () => ({ protocol: 'TLSv1.3' }),
    run: async () => ({ stdout: '' }),
    now: () => Date.parse('2026-12-05T15:44:56.000Z'),
  }
}

describe('recordTransportSnapshot', () => {
  it('appends one line under the given home', async () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-transport-snapshot-'))
    homes.push(home)
    const line = await recordTransportSnapshot('api.deepseek.com', 443, { home, io: refusedIo() })
    expect(line).toBe(
      '2026-12-05T15:44:56.000Z TRANSPORT api.deepseek.com:443'
      + ' dns=ok:3.173.21.63(0ms) tcp=ECONNREFUSED(0ms) tls=skipped(0ms)',
    )
    expect(readFileSync(transportDiagnosticsPath(home), 'utf8')).toBe(`${line}\n`)
  })

  it('appends to the same file across failures', async () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-transport-snapshot-'))
    homes.push(home)
    await recordTransportSnapshot('api.deepseek.com', 443, { home, io: refusedIo() })
    await recordTransportSnapshot('api.deepseek.com', 443, { home, io: refusedIo() })
    expect(readFileSync(transportDiagnosticsPath(home), 'utf8').trim().split('\n')).toHaveLength(2)
  })

  it('honors the probe deadline override', async () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-transport-snapshot-'))
    homes.push(home)
    const line = await recordTransportSnapshot('api.deepseek.com', 443, {
      home,
      timeoutMs: 5,
      io: { ...refusedIo(), connect: () => new Promise<void>(() => {}) },
    })
    expect(line).toContain('tcp=ETIMEDOUT(')
  })
})

describe('transportDiagnosticsPath', () => {
  it('resolves the log under the Harness home', () => {
    expect(transportDiagnosticsPath('/home/user/.dsh')).toBe(join('/home/user/.dsh', 'logs', 'transport-diagnostics.log'))
  })
})
