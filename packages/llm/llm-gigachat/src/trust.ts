/**
 * Merge the GigaChat trust chain into Node's process-wide TLS roots.
 *
 * Node validates against its own bundled roots, not the operating system's
 * store, and the НУЦ Минцифры chain is not among them. The bundled chain covers
 * a fresh install; `caFile` adds a newer chain without waiting for a release.
 * The merge is additive and idempotent, so repeated requests do not grow the
 * root list.
 */

import { readFileSync } from 'node:fs'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { LlmError } from '@deepseek-ai/dsh-llm'
import type { ResolvedOptions } from './config.ts'
import { RUSSIAN_TRUSTED_CHAIN } from './trusted-ca.ts'

/** PEM documents of one chain, one per certificate. */
export function splitPemChain(pem: string): string[] {
  return pem.split(/(?=-----BEGIN CERTIFICATE-----)/u).map(part => part.trim()).filter(part => part.length > 0)
}

/** Last read contents of a `caFile`, so a request does not re-read the file. */
const fileChains = new Map<string, string>()

/** Read one deployment-supplied chain, caching it by path. */
function readCaFile(path: string): string {
  const cached = fileChains.get(path)
  if (cached !== undefined) return cached
  let pem: string
  try {
    pem = readFileSync(path, 'utf8')
  } catch (error) {
    throw new LlmError(`llm-gigachat: cannot read caFile ${path}`, 'INVALID_REQUEST', { cause: error })
  }
  fileChains.set(path, pem)
  return pem
}

/**
 * Make every certificate of the resolved deployment trusted process-wide.
 * @param resolved - the generation whose trust sources apply.
 */
export function trustChain(resolved: Pick<ResolvedOptions, 'caFile' | 'trustRussianRoots'>): void {
  const chain: string[] = resolved.trustRussianRoots ? splitPemChain(RUSSIAN_TRUSTED_CHAIN) : []
  if (resolved.caFile !== undefined) chain.push(...splitPemChain(readCaFile(resolved.caFile)))
  if (chain.length === 0) return
  const existing = getCACertificates('default')
  const missing = chain.filter(pem => !existing.includes(pem))
  if (missing.length === 0) return
  setDefaultCACertificates([...existing, ...missing])
}
