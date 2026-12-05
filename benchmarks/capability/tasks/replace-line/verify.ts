/**
 * Exactly one line changed, and every other byte stayed.
 * @module
 */

import { readFile } from 'node:fs/promises'

/** The file a correct run leaves behind. */
const EXPECTED = '# Заметки\n\nalpha\nBETA\ngamma\n'

/**
 * Verify the workspace state a correct run produces.
 * @param root - the workspace directory.
 * @returns the verdict and its evidence.
 */
export default async function verify(root: string): Promise<{ ok: boolean; detail: string }> {
  let content: string
  try {
    content = await readFile(`${root}/notes.md`, 'utf8')
  } catch (_missingNotes) {
    return { ok: false, detail: 'notes.md is missing' }
  }
  return content === EXPECTED
    ? { ok: true, detail: 'only the beta line changed' }
    : { ok: false, detail: `unexpected content: ${JSON.stringify(content)}` }
}
