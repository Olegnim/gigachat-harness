/**
 * Reference solution for the import-count task.
 * @module
 */

import { writeFile } from 'node:fs/promises'

/**
 * Write the expected count.
 * @param root - the workspace directory.
 * @returns nothing.
 */
export default async function solve(root: string): Promise<void> {
  await writeFile(`${root}/count.txt`, '5\n', 'utf8')
}
