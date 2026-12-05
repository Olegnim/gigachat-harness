/**
 * The recorded transport diagnosis: one bounded line that names the layer that
 * failed, kept beside the failure so an outage stays diagnosable after the fact.
 */

import { describe, expect, it } from 'vitest'
import { describeTransportCause } from '../src/transport-failure.ts'
import { LlmError } from '../src/index.ts'

/** A connect-level cause the way undici reports it, with its errno fields. */
function connectError(address: string): Error {
  return Object.assign(new Error(`connect ECONNREFUSED ${address}`), {
    code: 'ECONNREFUSED', errno: -4078, syscall: 'connect', address, port: 443,
  })
}

describe('describeTransportCause', () => {
  it('keeps the errno chain a fetch failure hides', () => {
    const cause = Object.assign(new Error('getaddrinfo EAI_AGAIN api.deepseek.com'), {
      code: 'EAI_AGAIN', errno: -3001, syscall: 'getaddrinfo', hostname: 'api.deepseek.com',
    })
    const error = new TypeError('fetch failed', { cause })
    // Fields the message already names are omitted; the errno the message omits is kept.
    expect(describeTransportCause(error))
      .toBe('TypeError: fetch failed <- Error: getaddrinfo EAI_AGAIN api.deepseek.com [errno=-3001]')
  })

  it('lists every address an AggregateError refused', () => {
    const error = new AggregateError([connectError('127.0.0.1'), connectError('::1')], 'connect failed')
    expect(describeTransportCause(error))
      .toBe('AggregateError: connect failed <- Error: connect ECONNREFUSED 127.0.0.1 [errno=-4078 port=443] <- Error: connect ECONNREFUSED ::1 [errno=-4078 port=443]')
  })

  it('counts the aggregate members it does not render', () => {
    const members = ['127.0.0.1', '::1', '10.0.0.1', '10.0.0.2'].map(connectError)
    const diagnostic = describeTransportCause(new AggregateError(members, 'connect failed'))
    expect(diagnostic).toContain('1 more cause(s)')
  })

  it('stops at a bounded depth and length', () => {
    let nested: Error = new Error('innermost')
    for (let depth = 0; depth < 8; depth += 1) nested = new Error(`link ${depth}`, { cause: nested })
    const diagnostic = describeTransportCause(nested)
    expect(diagnostic).toContain('link 7')
    expect(diagnostic).toContain('link 3')
    expect(diagnostic).not.toContain('link 2')
    expect(diagnostic).not.toContain('innermost')
    expect(diagnostic?.length).toBeLessThanOrEqual(400)

    const long = describeTransportCause(new Error('x'.repeat(1000)))
    expect(long?.endsWith('…')).toBe(true)
    expect(long?.length).toBeLessThanOrEqual(400)
  })

  it('returns nothing when the cause chain carries nothing readable', () => {
    expect(describeTransportCause(undefined)).toBeUndefined()
    expect(describeTransportCause(null)).toBeUndefined()
    expect(describeTransportCause({})).toBeUndefined()
  })

  it('survives a hostile getter instead of failing the failure path', () => {
    const hostile = Object.defineProperty({}, 'message', { get() { throw new Error('getter failed') } })
    expect(describeTransportCause(hostile)).toBeUndefined()
  })

  it('records the diagnosis on the failure LlmError carries', () => {
    const error = new LlmError('DeepSeek Messages transport failed', 'TRANSPORT', {
      cause: new TypeError('fetch failed'),
      diagnostic: 'TypeError: fetch failed [code=EAI_AGAIN]',
    })
    expect(error.failure).toMatchObject({
      code: 'TRANSPORT',
      diagnostic: 'TypeError: fetch failed [code=EAI_AGAIN]',
    })
  })

  it('refuses an empty diagnosis rather than recording a blank one', () => {
    expect(() => new LlmError('failed', 'TRANSPORT', { diagnostic: '' }))
      .toThrow(/diagnostic must be a non-empty string/u)
  })
})
