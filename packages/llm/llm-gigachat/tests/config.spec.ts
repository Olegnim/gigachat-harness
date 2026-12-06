import { describe, expect, it } from 'vitest'
import { LlmError } from '@deepseek-ai/dsh-llm'
import { Config, resolveOptions } from '../src/config.ts'

describe('GigaChat configuration', () => {
  it('defaults to the personal tariff, the public endpoints, and the shipped catalog', () => {
    const config = Config({})
    expect(config.scope.get()).toBe('GIGACHAT_API_PERS')
    expect(config.authKeyEnv.get()).toBe('GIGACHAT_API_KEY')
    expect(config.baseURL.get()).toBe('https://api.giga.chat/v1')
    expect(config.oauthURL.get()).toBe('https://ngw.devices.sberbank.ru:9443/api/v2/oauth')
    expect(config.trustRussianRoots.get()).toBe(true)
    expect(config.maxConcurrentRequests.get()).toBe(1)
    expect(config.models.get().map(model => model.id)).toEqual([
      'GigaChat-2',
      'GigaChat-2-Pro',
      'GigaChat-2-Max',
      'GigaChat-3-Ultra',
      'GigaChat-3-Pro',
    ])
  })

  it('resolves one deployment generation with catalog fallbacks materialized', () => {
    const resolved = resolveOptions(Config({
      models: [{ id: 'GigaChat-2-Max' }],
      caFile: 'C:\\certs\\chain.pem',
      trustRussianRoots: false,
      temperature: 0.2,
    }))
    expect(resolved.baseURL).toBe('https://api.giga.chat/v1')
    expect(resolved.scope).toBe('GIGACHAT_API_PERS')
    expect(resolved.caFile).toBe('C:\\certs\\chain.pem')
    expect(resolved.trustRussianRoots).toBe(false)
    expect(resolved.temperature).toBe(0.2)
    expect(resolved.models).toEqual([{
      id: 'GigaChat-2-Max',
      name: 'GigaChat-2-Max',
      contextWindow: 128_000,
      maxTokens: 8_192,
      tools: true,
    }])
  })

  it('keeps a configured entry capacity over the deployment fallback', () => {
    const resolved = resolveOptions(Config({
      models: [{ id: 'GigaChat-3-Pro', name: 'Framed', contextWindow: 262_144, maxTokens: 16_384, tools: false }],
    }))
    expect(resolved.models[0]).toEqual({
      id: 'GigaChat-3-Pro',
      name: 'Framed',
      contextWindow: 262_144,
      maxTokens: 16_384,
      tools: false,
    })
  })

  it('strips a trailing slash from the API root', () => {
    expect(resolveOptions(Config({ baseURL: 'https://api.giga.chat/v1//' })).baseURL)
      .toBe('https://api.giga.chat/v1')
  })

  it('rejects an unknown access scope at load', () => {
    expect(() => resolveOptions(Config({ scope: 'GIGACHAT_API_OTHER' })))
      .toThrow(LlmError)
  })
})
