import { describe, expect, it } from 'vitest'
import { GIGACHAT_CATALOG, catalogModelOf } from '../src/catalog.ts'

describe('GigaChat catalog', () => {
  it('lists the documented individual models plus the 3 Pro route', () => {
    expect(GIGACHAT_CATALOG.map(model => model.id)).toEqual([
      'GigaChat-2',
      'GigaChat-2-Pro',
      'GigaChat-2-Max',
      'GigaChat-3-Ultra',
      'GigaChat-3-Pro',
    ])
    for (const model of GIGACHAT_CATALOG) {
      expect(model.contextWindow).toBe(128_000)
      expect(model.maxTokens).toBe(8_192)
    }
  })

  it('resolves canonical ids, legacy aliases, and case-insensitive spellings', () => {
    expect(catalogModelOf('GigaChat-2')?.name).toBe('GigaChat 2 Lite')
    expect(catalogModelOf('gigachat')?.id).toBe('GigaChat-2')
    expect(catalogModelOf(' GigaChat-Pro ')?.id).toBe('GigaChat-2-Pro')
    expect(catalogModelOf('GIGACHAT-MAX')?.id).toBe('GigaChat-2-Max')
    expect(catalogModelOf('GigaChat-3-Ultra')?.name).toBe('GigaChat 3 Ultra')
  })

  it('does not resolve a model this build does not ship', () => {
    expect(catalogModelOf('GigaChat-4')).toBeUndefined()
    expect(catalogModelOf('')).toBeUndefined()
  })
})
