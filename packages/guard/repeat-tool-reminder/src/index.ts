/**
 * Advisory per-agent detector for model-direct repeat calls. It enriches post-execute decisions
 * with logged model context without vetoing or rewriting calls. Configuration
 * and chain semantics live in the package README; rationale lives in the
 * repeat-tool-reminder Agent Note.
 * @module @deepseek-ai/dsh-repeat-tool-reminder
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContextFormed } from '@deepseek-ai/dsh-llm'
declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'repeat-tool-reminder': { kind: 'repeat-tool-reminder' } & ContextFormed
  }
}

import type { MessageSource } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import type { PostToolDecision, ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'

export const name = 'repeat-tool-reminder'

/**
 * Plugin config, validated by the same-named schemastery schema plus the
 * load-time checks in `apply` (misconfiguration fails loud: an empty
 * `thresholds` list, a non-integer, a value below 2, or a duplicate throws at
 * plugin load, never a silent fall-back). `include`/`exclude`/`restartCountAfter` entries are
 * `*`-wildcard predicates over tool names at call time, not references to
 * registry entries — a pattern matching no currently registered tool is valid
 * (`exclude: [mcp_*]` must stay legal in a deployment that loads no MCP tools).
 */
export interface Config {
  /** Consecutive-repeat counts that trigger a reminder (default `[3, 5, 8]`). */
  thresholds?: number[]
  /** Tool-name patterns to track; empty means every tool is tracked. */
  include?: string[]
  /** Tool-name patterns transparent to the chain (neither count nor reset). */
  exclude?: string[]
  /**
   * Tool-name patterns whose successful calls end the chain without counting,
   * such as waits and job reads that observe changing state, so repeating them
   * or repeating a call between them is not reported. Matched before
   * `include`/`exclude`; a failed call is counted like any other call.
   */
  restartCountAfter?: string[]
  /**
   * Maximum characters of canonical arguments quoted in the DETAILED reminder
   * (default 500). Large payloads (a `write` body, a long command) would
   * otherwise ride into the next request unbounded — precisely in a loop
   * scenario; the cap bounds the reminder, never the detection (the chain key
   * always compares the FULL canonical string). The same cap bounds the failure
   * message quoted by a failure reminder.
   */
  argumentsPreviewChars?: number
  /**
   * Counts of consecutive failed calls that each trigger one failure reminder
   * (default `[]`, which disables failure reminders entirely). A reminder fires
   * at most once per streak, so a long run of failures draws one nudge, not one
   * per call. Enabling any value also enables {@link Config.failureFamilyThreshold}.
   */
  failureThresholds?: number[]
  /**
   * Repeats of one cause — the same tool failing with the same error code —
   * that trigger one reminder naming the cause (default 3). It fires once per
   * cause and is independent of {@link Config.failureThresholds}.
   */
  failureFamilyThreshold?: number
  /**
   * Model-direct tool calls within one turn after which the model receives one
   * budget reminder (default 0, disabled). It is advisory and fires once per
   * turn, including for a task that legitimately needs many calls; use it when
   * the model tends to explore variants instead of finishing.
   */
  roundBudget?: number
}

export const Config: z<Config> = z.object({
  thresholds: z.array(z.number()).default([3, 5, 8]),
  include: z.array(z.string()).default([]),
  exclude: z.array(z.string()).default([]),
  restartCountAfter: z.array(z.string()).default([]),
  argumentsPreviewChars: z.number().default(500),
  failureThresholds: z.array(z.number()).default([]),
  failureFamilyThreshold: z.number().default(3),
  roundBudget: z.number().default(0),
})

/**
 * The `{kind:'repeat-tool-reminder'}` producer source stamped on every reminder
 * this guard injects — the label is load-bearing (an unlabeled context would
 * render as a user prompt in derived history).
 */
const REMINDER_SOURCE: MessageSource = { kind: 'repeat-tool-reminder' }

/**
 * The gentle first-threshold reminder. Keyed to `thresholds[0]`, not a literal
 * count, so a custom first threshold keeps the gentle-then-detailed escalation.
 */
const GENTLE_REMINDER =
  'You are repeating the exact same tool call with identical arguments. '
  + 'Carefully analyze the previous result before calling again: if the task is '
  + 'not complete, try a different approach or different arguments instead of '
  + 'repeating the call.'

/** The detailed later-threshold reminder naming the tool, the run length, and the canonical arguments. */
function detailedReminder(toolName: string, count: number, canonicalArguments: string): string {
  return 'Repeated tool call detected:\n'
    + `- tool: ${toolName}\n`
    + `- consecutive_calls: ${count}\n`
    + `- arguments: ${canonicalArguments}\n`
    + 'The repeated calls are not making progress. Do not call this tool with '
    + 'these exact arguments again. Inspect the latest result and choose a '
    + 'different action, different arguments, or finish the task if enough '
    + 'evidence has been gathered.'
}

/**
 * The consecutive-failure reminder: a run of failing calls, regardless of which
 * tools failed or how their arguments differ.
 * @param count - how many calls failed in a row.
 * @returns the model-facing reminder text.
 */
function failureStreakReminder(count: number): string {
  return `${count} consecutive tool calls failed. Repeating a failing approach is not progress: `
    + 'read the failure message, follow any remedy it names, and change the command, path, or arguments before the next call.'
}

/**
 * The repeated-cause reminder: one tool failing repeatedly with one error code.
 * @param toolName - the tool that failed.
 * @param count - how many consecutive calls failed with this cause.
 * @param code - the error code the calls shared, or `UNCODED` for a failure without one.
 * @param message - the bounded failure message, which carries the tool's own remedy.
 * @returns the model-facing reminder text.
 */
function failureFamilyReminder(toolName: string, count: number, code: string, message: string): string {
  return 'The same failure repeated:\n'
    + `- tool: ${toolName}\n`
    + `- consecutive_failures: ${count}\n`
    + `- error: ${code}\n`
    + `- message: ${message}\n`
    + 'One cause is producing these failures. Fix that cause before retrying; '
    + 'another attempt through the same path fails the same way.'
}

/**
 * Deep key-sort of a parsed-JSON value so two argument objects that differ
 * only in property order canonicalize identically. Arguments reach the guard
 * as the loop's `JSON.parse` output (or its raw-string fallback for malformed
 * argument JSON), so JSON's value domain is the whole input domain — no
 * bigint, cycle, or `undefined` handling exists because no input path can
 * produce them.
 */
function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue)
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortJsonValue(record[key])
    }
    return sorted
  }
  return value
}

/** Canonical string form of a call's arguments: deep key-sort, then stringify. */
function canonicalize(argumentsValue: unknown): string {
  return JSON.stringify(sortJsonValue(argumentsValue))
}

/** Compile one `*`-wildcard pattern to an anchored RegExp (every other regex metacharacter is matched literally). */
function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, String.raw`\$&`)
  return new RegExp(`^${escaped.replaceAll('*', '.*')}$`)
}

/**
 * Head-truncate the canonical arguments for quoting in the detailed reminder,
 * marking how much was omitted. Bounds only the model-visible text — the
 * chain key always uses the full canonical string.
 */
function previewArguments(canonical: string, cap: number): string {
  if (canonical.length <= cap) return canonical
  return `${canonical.slice(0, cap)}… (+${canonical.length - cap} more chars)`
}

/**
 * Validate `thresholds` per the fail-loud contract and return them sorted
 * ascending (the escalation rule reads `thresholds[0]` as the gentle tier, so
 * order is normalized here, once).
 */
function validateThresholds(values: number[]): number[] {
  if (values.length === 0) {
    throw new Error('repeat-tool-reminder: `thresholds` must not be empty')
  }
  for (const value of values) {
    if (!Number.isInteger(value) || value < 2) {
      throw new Error(`repeat-tool-reminder: invalid threshold ${value} — every threshold must be an integer >= 2`)
    }
  }
  if (new Set(values).size !== values.length) {
    throw new Error('repeat-tool-reminder: `thresholds` must not contain duplicates')
  }
  return [...values].sort((a, b) => a - b)
}

/**
 * The turn-budget reminder: the agent has spent more model-direct calls than the
 * configured budget without finishing.
 * @param rounds - how many model-direct calls this turn has made.
 * @returns the model-facing reminder text.
 */
function roundBudgetReminder(rounds: number): string {
  return `This turn has made ${rounds} tool calls. Decide now: finish with the evidence you already have, `
    + 'report what blocks you, or make one targeted call — do not keep exploring variants of the same step.'
}

/** One agent's current turn: its model-direct call count and whether the budget reminder already fired. */
interface TurnState {
  rounds: number
  reminded: boolean
}

/** One agent's consecutive-repeat chain: the last tracked call's identity key and its run length. */
interface Chain {
  key: string
  count: number
}

/**
 * One agent's consecutive-failure chain: the run length, the cause it currently
 * repeats (`tool` plus error code), and which reminders already fired in this
 * run.
 */
interface FailureChain {
  consecutive: number
  consecutiveReminded: boolean
  cause: string | undefined
  family: number
  familyReminded: boolean
}

/**
 * Validate `failureThresholds`: every value is an integer at least 2 and none
 * repeats. An empty list is valid and disables failure reminders.
 * @param values - configured consecutive-failure counts.
 * @returns the same counts sorted ascending.
 */
function validateFailureThresholds(values: number[]): number[] {
  for (const value of values) {
    if (!Number.isInteger(value) || value < 2) {
      throw new Error(`repeat-tool-reminder: invalid failure threshold ${value} — every threshold must be an integer >= 2`)
    }
  }
  if (new Set(values).size !== values.length) {
    throw new Error('repeat-tool-reminder: `failureThresholds` must not contain duplicates')
  }
  return [...values].sort((a, b) => a - b)
}

/**
 * Install the guard's listeners.
 * @param ctx - plugin context; listeners are scoped to it and disposed with it.
 * @param config - validated {@link Config}; `thresholds` is re-checked fail-loud here.
 */
export function apply(ctx: Context, config: Config): void {
  // schemastery's .default() guarantees the fields are set after validation.
  const thresholds = validateThresholds(config.thresholds as number[])
  const thresholdSet = new Set(thresholds)
  const includePatterns = (config.include as string[]).map(wildcardToRegExp)
  const excludePatterns = (config.exclude as string[]).map(wildcardToRegExp)
  const restartPatterns = (config.restartCountAfter as string[]).map(wildcardToRegExp)
  const argumentsPreviewChars = config.argumentsPreviewChars as number
  if (!Number.isInteger(argumentsPreviewChars) || argumentsPreviewChars < 1) {
    throw new Error(`repeat-tool-reminder: invalid argumentsPreviewChars ${argumentsPreviewChars} — must be an integer >= 1`)
  }

  const chains = new WeakMap<Agent, Chain>()
  const failureChains = new WeakMap<Agent, FailureChain>()
  const turns = new WeakMap<Agent, TurnState>()
  const roundBudget = config.roundBudget as number
  if (!Number.isInteger(roundBudget) || roundBudget < 0) {
    throw new Error(`repeat-tool-reminder: invalid roundBudget ${roundBudget} — must be 0 (disabled) or an integer >= 1`)
  }
  const failureThresholds = validateFailureThresholds(config.failureThresholds as number[])
  const failureThresholdSet = new Set(failureThresholds)
  const failureFamilyThreshold = config.failureFamilyThreshold as number
  if (!Number.isInteger(failureFamilyThreshold) || failureFamilyThreshold < 2) {
    throw new Error(`repeat-tool-reminder: invalid failureFamilyThreshold ${failureFamilyThreshold} — must be an integer >= 2`)
  }

  /** Whether a tool participates in the chain (untracked calls are transparent: they neither count nor reset). */
  function tracked(toolName: string): boolean {
    if (includePatterns.length > 0 && !includePatterns.some(pattern => pattern.test(toolName))) return false
    return !excludePatterns.some(pattern => pattern.test(toolName))
  }

  /**
   * Advance the calling agent's chains for one model-direct attempt and return
   * the reminders due at configured thresholds. Nested executions neither count
   * nor reset. Counting happens here — in post-execute — because denied calls
   * also flow through this waterfall (`ToolRuntime.execute` routes a deny
   * through the same pipeline), and a model hammering a denied call is exactly
   * the loop worth breaking.
   *
   * A failure streak and an identical-repeat chain are separate signals; when
   * both are due on one call, only the failure reminder is returned, because it
   * names the actionable cause rather than the repetition.
   */
  function observe(exec: ToolExecution, result: Readonly<ToolExecutionResult>): UserMessage[] {
    if (!exec.agent || exec.parent !== undefined) return []
    const agent = exec.agent
    const reminders: UserMessage[] = []
    const turn = turns.get(agent) ?? { rounds: 0, reminded: false }
    turn.rounds += 1
    if (roundBudget > 0 && !turn.reminded && turn.rounds >= roundBudget) {
      turn.reminded = true
      reminders.push(createUserMessage({
        content: [{ type: 'text', text: roundBudgetReminder(turn.rounds) }],
        source: { ...REMINDER_SOURCE, form: 'notice', summary: `${turn.rounds} calls this turn` },
      }))
    }
    turns.set(agent, turn)
    if (!result.isError && restartPatterns.some(pattern => pattern.test(exec.name))) {
      chains.delete(agent)
      failureChains.delete(agent)
      return reminders
    }
    if (!tracked(exec.name)) return reminders

    const failureTracking = failureThresholds.length > 0
    const failure = failureChains.get(agent) ?? {
      consecutive: 0,
      consecutiveReminded: false,
      cause: undefined,
      family: 0,
      familyReminded: false,
    }
    if (failureTracking && result.isError) {
      const code = result.error.info?.code ?? 'UNCODED'
      const cause = `${exec.name}\u0000${code}`
      failure.consecutive += 1
      if (failure.cause === cause) failure.family += 1
      else {
        failure.cause = cause
        failure.family = 1
        failure.familyReminded = false
      }
      if (!failure.consecutiveReminded && failureThresholdSet.has(failure.consecutive)) {
        failure.consecutiveReminded = true
        reminders.push(createUserMessage({
          content: [{ type: 'text', text: failureStreakReminder(failure.consecutive) }],
          source: { ...REMINDER_SOURCE, form: 'notice', summary: `${failure.consecutive} failed calls` },
        }))
      }
      if (!failure.familyReminded && failure.family >= failureFamilyThreshold) {
        failure.familyReminded = true
        reminders.push(createUserMessage({
          content: [{
            type: 'text',
            text: failureFamilyReminder(
              exec.name,
              failure.family,
              code,
              previewArguments(result.error.message, argumentsPreviewChars),
            ),
          }],
          source: { ...REMINDER_SOURCE, form: 'notice', summary: `${exec.name} × ${failure.family} (${code})` },
        }))
      }
    } else if (failureTracking) {
      failure.consecutive = 0
      failure.consecutiveReminded = false
      failure.cause = undefined
      failure.family = 0
      failure.familyReminded = false
    }
    if (failureTracking) failureChains.set(agent, failure)
    if (reminders.length > 0) return reminders

    const canonical = canonicalize(exec.arguments)
    const key = JSON.stringify([exec.name, canonical])
    const chain = chains.get(agent)
    const count = chain !== undefined && chain.key === key ? chain.count + 1 : 1
    chains.set(agent, { key, count })
    if (!thresholdSet.has(count)) return []
    const text = count === thresholds[0]
      ? GENTLE_REMINDER
      : detailedReminder(exec.name, count, previewArguments(canonical, argumentsPreviewChars))
    return [createUserMessage({
      content: [{ type: 'text', text }],
      source: { ...REMINDER_SOURCE, form: 'notice', summary: `${exec.name} × ${count}` },
    })]
  }

  // Observe-and-enrich, never veto: count first (state advances regardless of
  // the downstream outcome), DELEGATE so a later listener can still block or
  // replace, then fold the reminders onto whatever came back — additionalContexts
  // rides both decision variants, so a blocked call still gets the nudge.
  ctx.on('tools/post-execute', async (exec, result, next): Promise<PostToolDecision> => {
    const reminders = observe(exec, result)
    const downstream = await next()
    if (reminders.length === 0) return downstream
    return { ...downstream, additionalContexts: [...reminders, ...downstream.additionalContexts ?? []] }
  })

  // A user interjection changes the context; repetition across it is not a
  // loop. Pure reset hook: always delegates (attaching nothing, vetoing
  // nothing).
  ctx.on('agent/pre-step', ({ agent, messages }, next): Promise<PreStepDecision> => {
    if (messages.some(message => message.source.kind === 'user')) {
      chains.delete(agent)
      failureChains.delete(agent)
      turns.delete(agent)
    }
    return next()
  })
}
