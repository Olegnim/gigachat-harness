import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { LlmError } from '@deepseek-ai/dsh-llm'
import { RUSSIAN_TRUSTED_CHAIN } from '../src/trusted-ca.ts'
import { splitPemChain, trustChain } from '../src/trust.ts'

let baseline: string[] = []

beforeEach(() => {
  baseline = getCACertificates('default')
})

afterEach(() => {
  setDefaultCACertificates(baseline)
})

describe('GigaChat trust chain', () => {
  it('splits a PEM chain into its certificates', () => {
    expect(splitPemChain(RUSSIAN_TRUSTED_CHAIN)).toHaveLength(2)
    expect(splitPemChain('   ')).toEqual([])
  })

  it('adds the bundled chain once, however often a request runs', () => {
    trustChain({ trustRussianRoots: true })
    const after = getCACertificates('default')
    expect(after).toHaveLength(baseline.length + 2)
    trustChain({ trustRussianRoots: true })
    expect(getCACertificates('default')).toHaveLength(after.length)
  })

  it('adds a deployment chain on top of the bundled one', () => {
    const directory = mkdtempSync(join(tmpdir(), 'gigachat-ca-'))
    const file = join(directory, 'chain.pem')
    writeFileSync(file, RUSSIAN_TRUSTED_CHAIN)
    try {
      trustChain({ trustRussianRoots: false, caFile: file })
      expect(getCACertificates('default')).toHaveLength(baseline.length + 2)
      // The file is read once and reused for later requests.
      trustChain({ trustRussianRoots: false, caFile: file })
      expect(getCACertificates('default')).toHaveLength(baseline.length + 2)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('leaves the root store alone when no source is enabled', () => {
    trustChain({ trustRussianRoots: false })
    expect(getCACertificates('default')).toHaveLength(baseline.length)
  })

  it('fails loud on an unreadable deployment chain', () => {
    expect(() =>{  trustChain({ trustRussianRoots: false, caFile: 'C:\\missing\\chain.pem' }) }).toThrow(LlmError)
  })
})
