/**
 * The local network snapshot recorded beside a transport failure: a bounded
 * sample that names the layer which refused, so an outage is not mistaken for a
 * credential or endpoint problem.
 */

import { describe, expect, it, vi } from 'vitest'
import {
  captureTransportSnapshot, formatTransportSnapshot, parseEphemeralPorts, parseExcludedRanges, parseExhaustionEvents,
} from '../src/transport-probe.ts'
import type { TransportProbeIo, TransportSnapshot } from '../src/transport-probe.ts'

/** A probe IO where every layer succeeds unless a test overrides it. */
function fakeIo(overrides: Partial<TransportProbeIo> = {}): TransportProbeIo {
  return {
    platform: 'linux',
    resolve: async () => ['3.173.21.63'],
    connect: async () => {},
    handshake: async () => ({ protocol: 'TLSv1.3' }),
    run: async () => ({ stdout: '' }),
    now: () => Date.parse('2026-12-05T15:44:56.000Z'),
    ...overrides,
  }
}

/** An error carrying a socket-style code. */
function coded(code: string): Error {
  return Object.assign(new Error(code), { code })
}

const NETSTAT = [
  '  TCP    127.0.0.1:49500    0.0.0.0:0    LISTENING    1234',
  '  TCP    127.0.0.1:49501    127.0.0.1:443    ESTABLISHED    1234',
  '  TCP    127.0.0.1:8080    0.0.0.0:0    LISTENING    1234',
  '',
].join('\r\n')

const NETSHEX = [
  'Protocol tcp Port Exclusion Ranges',
  '',
  'Start Port    End Port',
  '----------    --------',
  '     49711       49810',
  '     50000       50059  *',
  '',
].join('\r\n')

const EVENTS = '2026-12-05T17:44:56.1234567+03:00 4231\r\n'

describe('captureTransportSnapshot', () => {
  it('samples DNS, TCP, and TLS in order', async () => {
    const snapshot = await captureTransportSnapshot({ host: 'api.deepseek.com', port: 443, io: fakeIo() })
    expect(snapshot).toMatchObject({
      at: '2026-12-05T15:44:56.000Z',
      host: 'api.deepseek.com',
      port: 443,
      dns: { ok: true, detail: '3.173.21.63' },
      tcp: { ok: true },
      tls: { ok: true, detail: 'TLSv1.3' },
    })
    expect(snapshot.pool).toBeUndefined()
    expect(snapshot.exhaustion).toBeUndefined()
  })

  it('skips TLS once the TCP connect is refused', async () => {
    const handshake = vi.fn(async () => ({ protocol: 'TLSv1.3' }))
    const snapshot = await captureTransportSnapshot({
      host: 'api.deepseek.com', port: 443, io: fakeIo({ connect: async () => { throw coded('ECONNREFUSED') }, handshake }),
    })
    expect(snapshot.tcp).toMatchObject({ ok: false, detail: 'ECONNREFUSED' })
    expect(snapshot.tls).toEqual({ ok: false, ms: 0, detail: 'skipped' })
    expect(handshake).not.toHaveBeenCalled()
  })

  it('skips TCP and TLS when the name does not resolve', async () => {
    const connect = vi.fn(async () => {})
    const snapshot = await captureTransportSnapshot({
      host: 'api.deepseek.com', port: 443, io: fakeIo({ resolve: async () => { throw coded('EAI_AGAIN') }, connect }),
    })
    expect(snapshot.dns).toMatchObject({ ok: false, detail: 'EAI_AGAIN' })
    expect(snapshot.tcp).toEqual({ ok: false, ms: 0, detail: 'dns failed' })
    expect(snapshot.tls).toEqual({ ok: false, ms: 0, detail: 'skipped' })
    expect(connect).not.toHaveBeenCalled()
  })

  it('bounds a stalled layer instead of waiting for it', async () => {
    const snapshot = await captureTransportSnapshot({
      host: 'api.deepseek.com', port: 443, timeoutMs: 10, io: fakeIo({ connect: () => new Promise<void>(() => {}) }),
    })
    expect(snapshot.tcp).toMatchObject({ ok: false, detail: 'ETIMEDOUT' })
  })

  it('samples the Windows port pool and recent exhaustion events', async () => {
    const run = vi.fn(async (command: string) => {
      if (command === 'netstat') return { stdout: NETSTAT }
      if (command === 'netsh') return { stdout: NETSHEX }
      return { stdout: EVENTS }
    })
    const snapshot = await captureTransportSnapshot({ host: 'api.deepseek.com', port: 443, io: fakeIo({ platform: 'win32', run }) })
    expect(snapshot.pool).toEqual({ used: 2, limit: 16_384, excluded: 160 })
    expect(snapshot.exhaustion).toEqual(['4231@17:44:56'])
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('keeps the exhaustion evidence when the port count is unavailable', async () => {
    const run = vi.fn(async (command: string) => {
      if (command === 'netstat') throw coded('ENOENT')
      return { stdout: EVENTS }
    })
    const snapshot = await captureTransportSnapshot({ host: 'api.deepseek.com', port: 443, io: fakeIo({ platform: 'win32', run }) })
    expect(snapshot.pool).toBeUndefined()
    expect(snapshot.exhaustion).toEqual(['4231@17:44:56'])
  })

  it('drops the exclusion count when netsh fails', async () => {
    const run = vi.fn(async (command: string) => {
      if (command === 'netsh') throw coded('ENOENT')
      if (command === 'netstat') return { stdout: NETSTAT }
      return { stdout: EVENTS }
    })
    const snapshot = await captureTransportSnapshot({ host: 'api.deepseek.com', port: 443, io: fakeIo({ platform: 'win32', run }) })
    expect(snapshot.pool).toEqual({ used: 2, limit: 16_384, excluded: 0 })
    expect(snapshot.exhaustion).toEqual(['4231@17:44:56'])
  })

  it('records no events when the event query fails', async () => {
    const run = vi.fn(async (command: string) => {
      if (command === 'powershell.exe') throw coded('ENOENT')
      return { stdout: command === 'netstat' ? NETSTAT : NETSHEX }
    })
    const snapshot = await captureTransportSnapshot({ host: 'api.deepseek.com', port: 443, io: fakeIo({ platform: 'win32', run }) })
    expect(snapshot.pool).toEqual({ used: 2, limit: 16_384, excluded: 160 })
    expect(snapshot.exhaustion).toBeUndefined()
  })

  it('runs no local command outside Windows', async () => {
    const run = vi.fn(async () => ({ stdout: '' }))
    await captureTransportSnapshot({ host: 'api.deepseek.com', port: 443, io: fakeIo({ run }) })
    expect(run).not.toHaveBeenCalled()
  })
})

describe('parseEphemeralPorts', () => {
  it('counts distinct local ports inside the dynamic range only', () => {
    expect(parseEphemeralPorts(NETSTAT)).toBe(2)
    expect(parseEphemeralPorts('  TCP    [::1]:49500    [::1]:443    ESTABLISHED    1')).toBe(1)
  })

  it('returns zero for a transcript without connections', () => {
    expect(parseEphemeralPorts('')).toBe(0)
    expect(parseEphemeralPorts('Active Connections\r\n')).toBe(0)
  })
})

describe('parseExcludedRanges', () => {
  it('sums every listed range', () => {
    expect(parseExcludedRanges(NETSHEX)).toBe(160)
  })

  it('ignores headers, malformed rows, and inverted ranges', () => {
    expect(parseExcludedRanges('Start Port    End Port\r\n    10    0\r\n  a  b\r\n')).toBe(0)
  })
})

describe('parseExhaustionEvents', () => {
  it('renders one id@time token per event line', () => {
    expect(parseExhaustionEvents(EVENTS)).toEqual(['4231@17:44:56'])
    expect(parseExhaustionEvents('2026-12-05T15:27:18.0000000+03:00 4266\n')).toEqual(['4266@15:27:18'])
  })

  it('ignores unrelated and malformed lines', () => {
    expect(parseExhaustionEvents('Service Control Manager 7040\n\nnot-a-time 4231\n')).toEqual([])
  })
})

describe('formatTransportSnapshot', () => {
  const snapshot: TransportSnapshot = {
    at: '2026-12-05T15:44:56.000Z',
    host: 'api.deepseek.com',
    port: 443,
    dns: { ok: true, ms: 3, detail: '3.173.21.63' },
    tcp: { ok: false, ms: 52, detail: 'ECONNREFUSED' },
    tls: { ok: false, ms: 0, detail: 'skipped' },
  }

  it('renders one line without optional Windows facts', () => {
    expect(formatTransportSnapshot(snapshot)).toBe(
      '2026-12-05T15:44:56.000Z TRANSPORT api.deepseek.com:443 dns=ok:3.173.21.63(3ms) tcp=ECONNREFUSED(52ms) tls=skipped(0ms)',
    )
  })

  it('marks a healthy path as NET rather than TRANSPORT', () => {
    expect(formatTransportSnapshot({ ...snapshot, tcp: { ok: true, ms: 31 }, tls: { ok: true, ms: 76, detail: 'TLSv1.3' } }))
      .toBe(
        '2026-12-05T15:44:56.000Z NET api.deepseek.com:443'
        + ' dns=ok:3.173.21.63(3ms) tcp=ok(31ms) tls=ok:TLSv1.3(76ms)',
      )
  })

  it('renders the pool and recent exhaustion events', () => {
    expect(formatTransportSnapshot({
      ...snapshot,
      pool: { used: 16_210, limit: 16_384, excluded: 450 },
      exhaustion: ['4231@17:44:56', '4266@15:27:18'],
    })).toBe(
      '2026-12-05T15:44:56.000Z TRANSPORT api.deepseek.com:443 dns=ok:3.173.21.63(3ms) tcp=ECONNREFUSED(52ms) tls=skipped(0ms)'
      + ' pool=16210/16384+excl450 recent=4231@17:44:56,4266@15:27:18',
    )
  })
})
