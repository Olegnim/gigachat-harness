/**
 * The adapter's transport-diagnostics hook: one sample per outage, only when the
 * route opted in, and never at the cost of the failure it describes.
 */

import { describe, expect, it, vi } from 'vitest'
import { adapter, options } from './helpers.ts'

/** Drain one model request to its failure. */
async function drainToFailure(llm: ReturnType<typeof adapter>): Promise<void> {
  for await (const _chunk of llm.stream(options())) { /* drain */ }
}

describe('DeepSeek transport diagnostics', () => {
  it('records the endpoint once per outage when the route enabled it', async () => {
    const onTransportFailure = vi.fn()
    const llm = adapter({ baseURL: 'http://127.0.0.1:1', transportDiagnostics: true }, { onTransportFailure })
    await expect(drainToFailure(llm)).rejects.toThrow('DeepSeek Messages transport failed')
    await expect(drainToFailure(llm)).rejects.toThrow('DeepSeek Messages transport failed')
    expect(onTransportFailure).toHaveBeenCalledTimes(1)
    expect(onTransportFailure).toHaveBeenCalledWith({ host: '127.0.0.1', port: 1 })
  })

  it('records nothing unless the route enabled it', async () => {
    const onTransportFailure = vi.fn()
    const llm = adapter({ baseURL: 'http://127.0.0.1:1' }, { onTransportFailure })
    await expect(drainToFailure(llm)).rejects.toThrow('DeepSeek Messages transport failed')
    expect(onTransportFailure).not.toHaveBeenCalled()
  })

  it('records nothing without a hook', async () => {
    const llm = adapter({ baseURL: 'http://127.0.0.1:1', transportDiagnostics: true })
    await expect(drainToFailure(llm)).rejects.toThrow('DeepSeek Messages transport failed')
  })

  it('keeps the transport failure when the hook itself throws', async () => {
    const llm = adapter(
      { baseURL: 'http://127.0.0.1:1', transportDiagnostics: true },
      { onTransportFailure: () => { throw new Error('snapshot failed') } },
    )
    await expect(drainToFailure(llm)).rejects.toThrow('DeepSeek Messages transport failed')
  })
})
