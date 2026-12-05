/**
 * Reference solution for the single-line replacement task.
 * @module
 */

import { readFile, writeFile } from 'node:fs/promises'

/**
 * Replace the one exact line.
 * @param root - the workspace directory.
 * @returns nothing.
 */
export default async function solve(root: string): Promise<void> {
  const path = `${root}/notes.md`
  const content = await readFile(path, 'utf8')
  await writeFile(path, content.replace('\nbeta\n', '\nBETA\n'), 'utf8')
}
