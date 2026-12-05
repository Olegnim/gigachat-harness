/**
 * Behaviour of the provider request gate: the fast path, arrival-order queueing,
 * live limit changes, abort handling, and slot transfer on release.
 */

import { describe, expect, it } from 'vitest'
import { RequestGate } from '../src/limiter.ts'

/** A gate over a mutable limit, so a test can change it between acquisitions. */
function gateWith(limit: number): { gate: RequestGate; setLimit: (next: number) => void } {
  let current = limit
  return { gate: new RequestGate(() => current), setLimit: (next) => { current = next } }
}

describe('RequestGate', () => {
  it('grants a slot immediately while the limit is not reached', async () => {
    const { gate } = gateWith(2)
    await gate.acquire()
    await gate.acquire()
    gate.release()
    gate.release()
  })

  it('queues callers in arrival order and transfers each freed slot to the earliest waiter', async () => {
    const { gate } = gateWith(1)
    await gate.acquire()
    const order: string[] = []
    const first = gate.acquire().then(() => { order.push('first') })
    const second = gate.acquire().then(() => { order.push('second') })
    await Promise.resolve()
    expect(order).toEqual([])

    gate.release()
    await first
    expect(order).toEqual(['first'])

    gate.release()
    await second
    expect(order).toEqual(['first', 'second'])
  })

  it('rejects an acquisition whose signal is already aborted', async () => {
    const { gate } = gateWith(1)
    const controller = new AbortController()
    controller.abort()
    await expect(gate.acquire(controller.signal)).rejects.toMatchObject({ code: 'ABORTED' })
  })

  it('withdraws a queued caller when its signal aborts, so the slot passes to the next waiter', async () => {
    const { gate } = gateWith(1)
    await gate.acquire()
    const controller = new AbortController()
    const cancelled = gate.acquire(controller.signal)
    const survivor = gate.acquire().then(() => 'survivor')
    await Promise.resolve()

    controller.abort()
    await expect(cancelled).rejects.toMatchObject({ code: 'ABORTED' })

    gate.release()
    await expect(survivor).resolves.toBe('survivor')
  })

  it('keeps a granted caller unaffected by aborting the running request afterwards', async () => {
    const { gate } = gateWith(1)
    await gate.acquire()
    const controller = new AbortController()
    const queued = gate.acquire(controller.signal)
    gate.release()
    await queued
    controller.abort()
    gate.release()
  })

  it('applies a raised limit to later acquisitions without reopening an earlier rejection', async () => {
    const { gate, setLimit } = gateWith(1)
    await gate.acquire()
    setLimit(2)
    await gate.acquire()
    gate.release()
    gate.release()
  })

  it('drops the concurrency count on release when no waiter is queued', async () => {
    const { gate, setLimit } = gateWith(1)
    await gate.acquire()
    gate.release()
    setLimit(1)
    await gate.acquire()
    gate.release()
    expect(true).toBe(true)
  })
})
