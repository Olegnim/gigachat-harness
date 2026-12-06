/**
 * Provider-neutral rendering of a transport failure's cause chain.
 *
 * An adapter wraps whatever the HTTP stack rejected with into its own
 * `LlmError(…, 'TRANSPORT')`, and that message names the provider, not the layer
 * that failed: `fetch` reports only `TypeError: fetch failed` and keeps the real
 * errno one or two `cause` links below (`EAI_AGAIN`, `ECONNREFUSED`,
 * `ENETUNREACH`, `CERT_HAS_EXPIRED`, …), sometimes inside an `AggregateError`
 * that carries one cause per resolved address. A recorded failure without that
 * chain cannot be diagnosed after the fact — an outage then looks exactly like
 * an invalid credential, and the operator is left guessing which layer refused.
 *
 * This module flattens the chain into one bounded line. Only fixed, non-secret
 * fields are kept (never headers, request bodies or authorization values), so
 * the result is safe to record in a session log.
 *
 * @module @deepseek-ai/dsh-llm/transport-failure
 */

/** Cause-chain fields worth recording, in reading order. */
const KEPT_FIELDS = ['code', 'errno', 'syscall', 'hostname', 'address', 'port'] as const
/** Characters kept from one node's message. */
const MESSAGE_LIMIT = 160
/** Characters kept from the whole rendering. */
const DIAGNOSIS_LIMIT = 400
/** Cause links followed; covers fetch → cause → AggregateError member. */
const MAX_DEPTH = 4
/** Members of one AggregateError kept; the rest only count. */
const MAX_MEMBERS = 3

/** Read a property without letting a hostile getter escape. */
function own(node: object, key: string): unknown {
  try {
    return (node as Record<string, unknown>)[key]
  } catch (_hostileGetter) {
    return undefined
  }
}

/** Keep primitive readings only; an object would stringify as noise. */
function scalar(value: unknown): string | undefined {
  if (typeof value === 'string') return value.length === 0 ? undefined : value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

/** Flatten whitespace and bound one node's message. */
function bounded(text: string): string {
  const flat = text.replace(/\s+/gu, ' ').trim()
  return flat.length > MESSAGE_LIMIT ? `${flat.slice(0, MESSAGE_LIMIT - 1)}…` : flat
}

/** Render one node as `name: message [field=value …]`, omitting values the message already names. */
function renderNode(node: object): string | undefined {
  const message = scalar(own(node, 'message'))
  if (message === undefined) return undefined
  const name = scalar(own(node, 'name')) ?? 'Error'
  const fields: string[] = []
  for (const key of KEPT_FIELDS) {
    const value = scalar(own(node, key))
    if (value !== undefined && !message.includes(value)) fields.push(`${key}=${value}`)
  }
  const flat = bounded(message)
  return `${name}: ${flat}${fields.length === 0 ? '' : ` [${fields.join(' ')}]`}`
}

/** Child causes of one node: an AggregateError's members, then its own cause. */
function children(node: object): unknown[] {
  const collected: unknown[] = []
  const aggregate: unknown = node instanceof AggregateError ? node.errors : own(node, 'errors')
  if (Array.isArray(aggregate)) {
    const members: unknown[] = aggregate
    collected.push(...members.slice(0, MAX_MEMBERS))
    if (members.length > MAX_MEMBERS) collected.push(`${members.length - MAX_MEMBERS} more cause(s)`)
  }
  const cause = own(node, 'cause')
  if (cause !== undefined) collected.push(cause)
  return collected
}

/** Flatten one value and its causes, outermost first, without repeating a rendering. */
function collect(value: unknown, depth: number): string[] {
  if (depth > MAX_DEPTH || value === null || value === undefined) return []
  if (typeof value !== 'object') {
    const text = scalar(value)
    return text === undefined ? [] : [bounded(text)]
  }
  const rendered = renderNode(value)
  const parts = rendered === undefined ? [] : [rendered]
  for (const child of children(value)) {
    for (const part of collect(child, depth + 1)) {
      if (!parts.includes(part)) parts.push(part)
    }
  }
  return parts
}

/**
 * Render the cause chain of a transport failure into one bounded line.
 * @param error - the value an adapter caught before wrapping it.
 * @returns `outermost <- inner <- inner`, or undefined when nothing is readable.
 */
export function describeTransportCause(error: unknown): string | undefined {
  const parts = collect(error, 0)
  if (parts.length === 0) return undefined
  const text = parts.join(' <- ')
  return text.length > DIAGNOSIS_LIMIT ? `${text.slice(0, DIAGNOSIS_LIMIT - 1)}…` : text
}
