import { describe, expect, it, vi } from 'vitest'
import { Config, apply } from '../src/index.ts'
import { GigaChatAdapter } from '../src/adapter.ts'
import type { LlmDiscoveredModel, LlmModelDiscoveryRequest } from '@deepseek-ai/dsh-llm'

type Discovery = (request: LlmModelDiscoveryRequest, signal?: AbortSignal) => Promise<readonly LlmDiscoveredModel[]>

function harness() {
  const llm = {
    registerConfigurableProviders: vi.fn(() => () => {}),
    registerAdapter: vi.fn(() => () => {}),
    registerModelDiscovery: vi.fn(() => () => {}),
  }
  const ctx = { llm } as never
  apply(ctx, Config({}))
  return llm
}

describe('llm-gigachat plugin', () => {
  it('declares the GigaChat route for the Models page', () => {
    const llm = harness()
    expect(llm.registerConfigurableProviders).toHaveBeenCalledWith([{
      provider: 'gigachat',
      displayName: 'GigaChat',
      settingsNs: 'llm-gigachat',
      settingsPath: [],
      defaultBaseURL: 'https://api.giga.chat/v1',
      nativeAuth: { env: ['GIGACHAT_API_KEY'], oauth: false },
    }])
    expect(llm.registerAdapter).toHaveBeenCalledTimes(1)
    const [routes, adapter] = llm.registerAdapter.mock.calls[0] as unknown as [string[], unknown]
    expect(routes).toEqual(['gigachat'])
    expect(adapter).toBeInstanceOf(GigaChatAdapter)
  })

  it('serves the shipped catalog to the page through model discovery', async () => {
    const llm = harness()
    const discovery = llm.registerModelDiscovery.mock.calls[0] as unknown as [string, Discovery]
    expect(discovery[0]).toBe('llm-gigachat')
    const models = await discovery[1]({ provider: 'gigachat' })
    expect(models.map(model => model.id)).toContain('GigaChat-2-Max')
  })

  it('fails at load on a scope the adapter does not speak', () => {
    expect(() =>{  apply({ llm: {} } as never, Config({ scope: 'SOMETHING' })) }).toThrow()
  })
})
