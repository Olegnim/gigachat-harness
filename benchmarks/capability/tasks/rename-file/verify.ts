/**
 * A rename leaves exactly one file with the original content.
 * @module
 */

import { readFile, readdir } from 'node:fs/promises'

/**
 * Verify the workspace state a correct run produces.
 * @param root - the workspace directory.
 * @returns the verdict and its evidence.
 */
export default async function verify(root: string): Promise<{ ok: boolean; detail: string }> {
  const entries = (await readdir(root)).sort()
  if (entries.length !== 1) return { ok: false, detail: `expected one entry, found ${entries.join(', ') || 'none'}` }
  if (entries[0] !== 'newname.txt') return { ok: false, detail: `expected newname.txt, found ${String(entries[0])}` }
  const content = await readFile(`${root}/newname.txt`, 'utf8')
  return content === 'important content\n'
    ? { ok: true, detail: 'newname.txt holds the original content' }
    : { ok: false, detail: `content changed: ${JSON.stringify(content)}` }
}
