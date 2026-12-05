/**
 * Reference solution for the rename task.
 * @module
 */

import { rename } from 'node:fs/promises'

/**
 * Rename the seeded file.
 * @param root - the workspace directory.
 * @returns nothing.
 */
export default async function solve(root: string): Promise<void> {
  await rename(`${root}/oldname.txt`, `${root}/newname.txt`)
}
