import { afterEach, describe, expect, it, vi } from 'vitest'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { LlmError } from '@deepseek-ai/dsh-llm'
import { Config, resolveOptions } from '../src/config.ts'
import { discoverGigaChatModels } from '../src/discovery.ts'

const baseline = getCACertificates('default')

afterEach(() => {
  vi.unstubAllGlobals()
  setDefaultCACertificates(baseline)
})

function ok(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function context(options: { readCredentials?: () => Promise<{ authorization: string }> } = {}) {
  return {
    resolved: resolveOptions(Config({})),
    readCredentials: vi.fn(options.readCredentials ?? (async () => ({ authorization: 'stored-key' }))),
    provider: 'gigachat',
  }
}

describe('GigaChat model discovery', () => {
  it('answers a route-only request from the shipped catalog without a request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const models = await discoverGigaChatModels({ provider: 'gigachat' }, context())
    expect(models.map(model => model.id)).toEqual([
      'GigaChat-2', 'GigaChat-2-Pro', 'GigaChat-2-Max', 'GigaChat-3-Ultra', 'GigaChat-3-Pro',
    ])
    expect(models[0]).toMatchObject({ name: 'GigaChat 2 Lite', contextWindow: 128_000, inputModalities: ['text'] })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks the endpoint with the typed key and keeps only catalog chat models', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok({ access_token: 'token-1', expires_at: Date.now() + 600_000 }))
      .mockResolvedValueOnce(ok({
        data: [
          { id: 'GigaChat', type: 'chat' },
          { id: 'GigaChat-Pro', type: 'chat' },
          { id: 'Embeddings', type: 'embedder' },
          { id: 'GigaChat-4', type: 'chat' },
          { id: 'GigaChat-3-Ultra' },
          'not-a-model',
        ],
      }))
    vi.stubGlobal('fetch', fetchMock)
    const models = await discoverGigaChatModels({
      provider: 'gigachat',
      apiKey: 'typed-key',
      baseURL: 'https://gateway.example/v1/',
    }, context())
    expect(models.map(model => model.id)).toEqual(['GigaChat-2', 'GigaChat-2-Pro', 'GigaChat-3-Ultra'])
    const oauthCall = fetchMock.mock.calls[0] as [string, RequestInit]
    const listingCall = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(oauthCall[0]).toBe('https://ngw.devices.sberbank.ru:9443/api/v2/oauth')
    expect(listingCall[0]).toBe('https://gateway.example/v1/models')
    expect((listingCall[1].headers as Record<string, string>).authorization).toBe('Bearer token-1')
  })

  it('uses the stored credential when the draft names an endpoint but no key', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok({ access_token: 'token-2', expires_at: Date.now() + 600_000 }))
      .mockResolvedValueOnce(ok({ data: [{ id: 'GigaChat-2-Max', type: 'chat' }] }))
    vi.stubGlobal('fetch', fetchMock)
    const ctx = context()
    const models = await discoverGigaChatModels({
      provider: 'gigachat',
      apiKey: '   ',
      baseURL: 'https://api.giga.chat/v1',
    }, ctx)
    expect(models.map(model => model.id)).toEqual(['GigaChat-2-Max'])
    expect(ctx.readCredentials).toHaveBeenCalledOnce()
    expect((fetchMock.mock.calls[1] as [string])[0]).toBe('https://api.giga.chat/v1/models')
  })

  it('maps a refused listing onto the failure vocabulary', async () => {
    for (const [status, code] of [[401, 'AUTH'], [403, 'AUTH'], [429, 'RATE_LIMIT'], [500, 'HTTP_500']] as const) {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(ok({ access_token: 'token', expires_at: Date.now() + 600_000 }))
        .mockResolvedValueOnce(new Response('no', { status }))
      vi.stubGlobal('fetch', fetchMock)
      const failure: unknown = await discoverGigaChatModels({ provider: 'gigachat', apiKey: 'key' }, context()).then(
        () => { throw new Error('expected the listing to be refused') },
        (error: unknown) => error,
      )
      expect(failure).toBeInstanceOf(LlmError)
      expect((failure as LlmError).code).toBe(code)
      vi.unstubAllGlobals()
      setDefaultCACertificates(baseline)
    }
  })

  it('reports an unreachable endpoint and a cancelled request', async () => {
    const unreachable = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))
    vi.stubGlobal('fetch', unreachable)
    await expect(discoverGigaChatModels({ provider: 'gigachat', apiKey: 'key' }, context()))
      .rejects.toMatchObject({ code: 'TRANSPORT' })

    const controller = new AbortController()
    controller.abort()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('cancelled')))
    await expect(discoverGigaChatModels({ provider: 'gigachat', apiKey: 'key' }, context(), controller.signal))
      .rejects.toMatchObject({ code: 'ABORTED' })
  })

  it('rejects a listing body it cannot read', async () => {
    for (const body of [null, { data: 'nope' }, []]) {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(ok({ access_token: 'token', expires_at: Date.now() + 600_000 }))
        .mockResolvedValueOnce(ok(body))
      vi.stubGlobal('fetch', fetchMock)
      await expect(discoverGigaChatModels({ provider: 'gigachat', apiKey: 'key' }, context()))
        .rejects.toMatchObject({ code: 'MALFORMED_RESPONSE' })
      vi.unstubAllGlobals()
      setDefaultCACertificates(baseline)
    }
  })
})
