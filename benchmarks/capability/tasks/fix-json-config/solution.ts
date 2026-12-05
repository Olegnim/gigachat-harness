/**
 * Reference solution for the JSON-repair task.
 * @module
 */

import { writeFile } from 'node:fs/promises'

/**
 * Rewrite the config as valid JSON with the requested retry count.
 * @param root - the workspace directory.
 * @returns nothing.
 */
export default async function solve(root: string): Promise<void> {
  const body = `${JSON.stringify({ name: 'demo', retries: 3 }, null, 2)}\n`
  await writeFile(`${root}/config.json`, body, 'utf8')
}
