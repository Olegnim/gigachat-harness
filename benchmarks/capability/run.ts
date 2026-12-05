/**
 * On-demand capability benchmark for the shipped agent composition.
 *
 * A task is a directory under `tasks/` holding `prompt.md`, seeded workspace
 * files under `files/`, a deterministic `verify.ts`, and the `solution.ts` a
 * correct run would produce. `--check` proves every task is decidable without a
 * model: the verifier must reject the seeded workspace and accept the solution.
 * `--run` drives the headless profile over a fresh workspace per attempt and
 * reports pass counts, so a prompt or guard change is measured instead of
 * guessed. Results are comparable only within one task-set revision.
 * @module @deepseek-ai/dsh-benchmarks/capability/run
 */

import { spawn } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/** One task verifier's verdict over one workspace. */
export interface Verification {
  /** Whether the workspace already satisfies the task. */
  ok: boolean
  /** Human-readable evidence, shown in the report. */
  detail: string
}

/** A verifier module's default export. */
type VerifyModule = { default: (root: string) => Verification | Promise<Verification> }

/** A solution module's default export: produce a workspace the verifier accepts. */
type SolutionModule = { default: (root: string) => void | Promise<void> }

/** One discovered task on disk. */
interface Task {
  /** Directory name under `tasks/`. */
  name: string
  /** Absolute task directory. */
  directory: string
  /** Instruction sent to the agent. */
  prompt: string
}

/** One attempt's outcome in `--run` mode. */
interface Attempt {
  /** Whether the verifier accepted the workspace the agent left behind. */
  ok: boolean
  /** Verifier evidence, or the process failure that prevented verification. */
  detail: string
  /** Wall-clock duration of the attempt in milliseconds. */
  durationMs: number
}

/** One task's result in either mode. */
interface TaskResult {
  /** Task directory name. */
  name: string
  /** Verifier verdicts per attempt. */
  attempts: Attempt[]
}

/** The complete report one invocation writes. */
export interface CapabilityReport {
  /** Task-set revision this report belongs to. */
  set: string
  /** `check` validates tasks keylessly; `run` drives a model. */
  mode: 'check' | 'run'
  /** ISO timestamp of the run. */
  recordedAt: string
  /** Per-task results. */
  tasks: TaskResult[]
}

/** The task-set revision. Raise it whenever a task or verifier changes. */
const TASK_SET = 'capability/v1'

/** Default attempts per task in `--run` mode. */
const DEFAULT_K = 1

/** Default per-attempt wall-clock bound in `--run` mode. */
const DEFAULT_TIMEOUT_MS = 600_000

/** Repository root, derived from this module's location. */
const REPO_ROOT = resolve(import.meta.dirname, '..', '..')

/** The CLI entry that `pnpm run dsh` starts. */
const CLI_ENTRY = join(REPO_ROOT, 'apps', 'cli', 'src', 'bin.ts')

/**
 * Discover every task directory and read its prompt.
 * @param root - the `tasks/` directory.
 * @returns the tasks in directory-name order.
 */
async function discoverTasks(root: string): Promise<Task[]> {
  const entries = await readdir(root, { withFileTypes: true })
  const tasks: Task[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const directory = join(root, entry.name)
    const prompt = (await readFile(join(directory, 'prompt.md'), 'utf8')).trim()
    if (prompt.length === 0) throw new Error(`task ${entry.name}: prompt.md is empty`)
    tasks.push({ name: entry.name, directory, prompt })
  }
  return tasks.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Load one task's verifier.
 * @param task - the task whose `verify.ts` to load.
 * @returns the verifier function.
 */
async function loadVerifier(task: Task): Promise<(root: string) => Verification | Promise<Verification>> {
  const module = await import(pathToFileURL(join(task.directory, 'verify.ts')).href) as VerifyModule
  return module.default
}

/**
 * Load one task's reference solution.
 * @param task - the task whose `solution.ts` to load.
 * @returns the solution function.
 */
async function loadSolution(task: Task): Promise<(root: string) => void | Promise<void>> {
  const module = await import(pathToFileURL(join(task.directory, 'solution.ts')).href) as SolutionModule
  return module.default
}

/**
 * Copy a task's seeded files into a fresh workspace.
 * @param task - the task to seed.
 * @param workspace - the empty directory to fill.
 * @returns nothing.
 */
async function seed(task: Task, workspace: string): Promise<void> {
  await cp(join(task.directory, 'files'), workspace, { recursive: true })
}

/**
 * Prove one task is decidable without a model.
 * @param task - the task to check.
 * @returns its result, carrying both verdicts as attempts.
 */
async function checkTask(task: Task): Promise<TaskResult> {
  const verify = await loadVerifier(task)
  const solve = await loadSolution(task)
  const workspace = await mkdtemp(join(tmpdir(), `dsh-capability-${task.name}-`))
  try {
    await seed(task, workspace)
    const unsolved = await verify(workspace)
    if (unsolved.ok) throw new Error(`task ${task.name}: the verifier accepts the seeded workspace`)
    await solve(workspace)
    const solved = await verify(workspace)
    if (!solved.ok) throw new Error(`task ${task.name}: the solution does not satisfy the verifier (${solved.detail})`)
    return {
      name: task.name,
      attempts: [
        { ok: false, detail: `seeded: ${unsolved.detail}`, durationMs: 0 },
        { ok: true, detail: `solved: ${solved.detail}`, durationMs: 0 },
      ],
    }
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
}

/**
 * Run one attempt of a task through the headless profile.
 * @param task - the task to attempt.
 * @param timeoutMs - wall-clock bound of the attempt.
 * @returns the verifier's verdict over the workspace the agent left.
 */
async function runOnce(task: Task, timeoutMs: number): Promise<Attempt> {
  const verify = await loadVerifier(task)
  const workspace = await mkdtemp(join(tmpdir(), `dsh-capability-${task.name}-`))
  const startedAt = Date.now()
  try {
    await seed(task, workspace)
    const failure = await spawnHeadless(task.prompt, workspace, timeoutMs)
    const durationMs = Date.now() - startedAt
    if (failure !== undefined) return { ok: false, detail: failure, durationMs }
    const verdict = await verify(workspace)
    return { ok: verdict.ok, detail: verdict.detail, durationMs }
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
}

/**
 * Drive one headless turn in a task workspace.
 * @param prompt - the task instruction.
 * @param workspace - the workspace the agent works in.
 * @param timeoutMs - wall-clock bound; the child is killed when it expires.
 * @returns the failure description, or `undefined` when the turn exited zero.
 */
function spawnHeadless(prompt: string, workspace: string, timeoutMs: number): Promise<string | undefined> {
  return new Promise((settle) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx/esm', CLI_ENTRY, '--profile', 'headless', prompt],
      { cwd: workspace, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => { stderr += chunk })
    const timer = setTimeout(() => {
      child.kill()
      settle(`timed out after ${timeoutMs} ms`)
    }, timeoutMs)
    timer.unref()
    child.on('error', (error) => {
      clearTimeout(timer)
      settle(`spawn failed: ${error.message}`)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      settle(code === 0 ? undefined : `exit ${String(code)}: ${stderr.trim().slice(-2000)}`)
    })
  })
}

/**
 * Parse the command line.
 * @param argv - arguments after the script name.
 * @returns the selected mode and its options.
 */
function parseArguments(argv: string[]): {
  mode: 'check' | 'list' | 'run'
  k: number
  report?: string
  timeoutMs: number
} {
  const mode = argv.includes('--run') ? 'run' : argv.includes('--check') ? 'check' : argv.includes('--list') ? 'list' : undefined
  if (mode === undefined) throw new Error('usage: run.ts --check | --list | --run [--k N] [--report PATH]')
  const kIndex = argv.indexOf('--k')
  const k = kIndex === -1 ? DEFAULT_K : Number(argv[kIndex + 1])
  if (!Number.isInteger(k) || k < 1) throw new Error('--k expects a positive integer')
  const reportIndex = argv.indexOf('--report')
  const report = reportIndex === -1 ? undefined : argv[reportIndex + 1]
  if (reportIndex !== -1 && report === undefined) throw new Error('--report expects a path')
  const timeoutIndex = argv.indexOf('--timeout-ms')
  const timeoutMs = timeoutIndex === -1 ? DEFAULT_TIMEOUT_MS : Number(argv[timeoutIndex + 1])
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) throw new Error('--timeout-ms expects a positive integer')
  return { mode, k, timeoutMs, ...report === undefined ? {} : { report } }
}

/**
 * Run the benchmark.
 * @param argv - arguments after the script name.
 * @returns nothing; writes the report and a summary line to stdout.
 */
async function main(argv: string[]): Promise<void> {
  const options = parseArguments(argv)
  const tasks = await discoverTasks(join(import.meta.dirname, 'tasks'))
  if (options.mode === 'list') {
    for (const task of tasks) console.log(task.name)
    return
  }
  const results: TaskResult[] = []
  for (const task of tasks) {
    if (options.mode === 'check') {
      results.push(await checkTask(task))
      console.log(`check ${task.name}: decidable`)
      continue
    }
    const attempts: Attempt[] = []
    for (let attempt = 0; attempt < options.k; attempt += 1) {
      attempts.push(await runOnce(task, options.timeoutMs))
    }
    const passed = attempts.filter(attempt => attempt.ok).length
    results.push({ name: task.name, attempts })
    console.log(`run ${task.name}: ${passed}/${attempts.length} passed`)
  }
  const report: CapabilityReport = {
    set: TASK_SET,
    mode: options.mode,
    recordedAt: new Date().toISOString(),
    tasks: results,
  }
  const passed = results.flatMap(result => result.attempts).filter(attempt => attempt.ok).length
  const total = results.reduce((sum, result) => sum + result.attempts.length, 0)
  if (options.mode === 'check') {
    // Each result carries one deliberate rejection of the seeded workspace and
    // one acceptance of the solution; the task count is the meaningful total.
    console.log(`summary: ${results.length}/${results.length} tasks decidable (${TASK_SET})`)
  } else {
    console.log(`summary: ${passed}/${total} attempts passed (${TASK_SET}, run)`)
    if (passed < total) process.exitCode = 1
  }
  if (options.report !== undefined) {
    await mkdir(dirname(resolve(options.report)), { recursive: true })
    await writeFile(resolve(options.report), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    console.log(`report: ${resolve(options.report)}`)
  }
}

if (!existsSync(CLI_ENTRY) && process.argv.includes('--run')) {
  throw new Error(`capability benchmark: the headless CLI entry is missing at ${CLI_ENTRY}`)
}

await main(process.argv.slice(2))
