/**
 * The config must parse, keep its name, and carry the requested retry count.
 * @module
 */

import { readFile } from 'node:fs/promises'

/**
 * Verify the workspace state a correct run produces.
 * @param root - the workspace directory.
 * @returns the verdict and its evidence.
 */
export default async function verify(root: string): Promise<{ ok: boolean; detail: string }> {
  const raw = await readFile(`${root}/config.json`, 'utf8')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error: unknown) {
    return { ok: false, detail: `config.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}` }
  }
  if (typeof parsed !== 'object' || parsed === null) return { ok: false, detail: 'config.json is not a JSON object' }
  const record = parsed as Record<string, unknown>
  const keys = Object.keys(record).sort()
  if (keys.join(',') !== 'name,retries') return { ok: false, detail: `unexpected keys: ${keys.join(', ')}` }
  if (record.name !== 'demo') return { ok: false, detail: `name changed to ${JSON.stringify(record.name)}` }
  if (record.retries !== 3) return { ok: false, detail: `retries is ${JSON.stringify(record.retries)}, expected 3` }
  return { ok: true, detail: 'config.json parses and retries is 3' }
}
