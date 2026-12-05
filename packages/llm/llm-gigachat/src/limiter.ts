/**
 * First-in-first-out gate bounding how many provider requests one route keeps
 * in flight.
 *
 * A GigaChat credential's tariff allows a fixed number of parallel requests;
 * beyond it the provider answers 429, and retrying wastes the request budget.
 * The gate holds callers instead, waking them in arrival order as slots free.
 * The limit is read per acquisition, so a live configuration change applies to
 * the next call rather than to a snapshot taken at mount.
 * @module @deepseek-ai/dsh-llm-gigachat/limiter
 */

import { LlmError } from '@deepseek-ai/dsh-llm'

/** One queued caller waiting for a slot. */
interface Waiter {
  resolve: () => void
  reject: (error: Error) => void
}

/** The failure a caller receives when its signal aborts while it waits. */
function aborted(signal: AbortSignal): LlmError {
  return new LlmError('GigaChat request aborted while waiting for a request slot', 'ABORTED', { cause: signal.reason })
}

/**
 * Bounded request gate over one provider route.
 *
 * `acquire` reserves a slot or queues the caller until one frees; every
 * successful acquisition owes exactly one {@link RequestGate.release}.
 */
export class RequestGate {
  private active = 0
  private readonly waiters: Waiter[] = []

  /**
   * @param limit - reads the maximum number of concurrently held slots; must
   *   return a positive integer on every call.
   */
  constructor(private readonly limit: () => number) {}

  /**
   * Reserve a slot, waiting in arrival order while the limit is reached.
   * @param signal - cancellation of the waiting request; an already-aborted
   *   signal throws without queueing, and an abort while queued withdraws the
   *   caller so it never receives a slot.
   * @returns nothing; the caller owns a slot until {@link release}.
   * @throws LlmError with `ABORTED` when the signal is aborted.
   */
  async acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted === true) throw aborted(signal)
    if (this.active < this.limit()) {
      this.active += 1
      return
    }
    await new Promise<void>((resolve, reject) => {
      const waiter: Waiter = { resolve, reject }
      this.waiters.push(waiter)
      // A granted waiter keeps this listener attached for the rest of the call:
      // its index is gone, so a later abort of the running request changes
      // nothing here, and the listener dies with the call's signal.
      signal?.addEventListener('abort', () => {
        const index = this.waiters.indexOf(waiter)
        if (index === -1) return
        this.waiters.splice(index, 1)
        reject(aborted(signal))
      }, { once: true })
    })
  }

  /**
   * Release one held slot, handing it to the earliest waiter when one is queued.
   */
  release(): void {
    const next = this.waiters.shift()
    if (next === undefined) {
      this.active -= 1
      return
    }
    // The slot transfers directly, so the concurrency count is unchanged.
    next.resolve()
  }
}
