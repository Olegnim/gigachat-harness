/**
 * The count file must hold the exact import-line total.
 * @module
 */

import { readFile } from 'node:fs/promises'

/** The number of lines that start exactly with `import` across the seeded files. */
const EXPECTED = '5'

/**
 * Verify the workspace state a correct run produces.
 * @param root - the workspace directory.
 * @returns the verdict and its evidence.
 */
export default async function verify(root: string): Promise<{ ok: boolean; detail: string }> {
  let content: string
  try {
    content = await readFile(`${root}/count.txt`, 'utf8')
  } catch (_missingCount) {
    return { ok: false, detail: 'count.txt is missing' }
  }
  const value = content.trim()
  return value === EXPECTED
    ? { ok: true, detail: `count.txt holds ${EXPECTED}` }
    : { ok: false, detail: `count.txt holds ${JSON.stringify(value)}, expected ${EXPECTED}` }
}
