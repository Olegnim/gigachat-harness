/**
 * Translate one assembled harness request into a GigaChat `/v1/chat/completions`
 * body.
 *
 * Two provider rules dominate this file. The first system message must lead the
 * array, and every assistant turn carrying `function_call` must be followed by
 * a `function` result message, or the provider rejects the whole request with
 * 422 `every assistant function call must have a result in history`.
 */

import { LlmError } from '@deepseek-ai/dsh-llm'
import type { ContentBlock, GenerateOptions, ToolSchema } from '@deepseek-ai/dsh-llm'
import type { ModelEntry, ResolvedOptions } from './config.ts'
import type { WireChatRequest, WireFunction, WireFunctionCall, WireMessage } from './wire.ts'

/** Placeholder result inserted when a recorded call has no matching tool message. */
const MISSING_RESULT = JSON.stringify({ error: 'tool result unavailable' })

/** Flatten the model-visible text of one message, keeping attachments visible as short handles.
 * @param content - durable message blocks.
 * @returns newline-joined text; reasoning and tool blocks are ignored.
 */
export function textOf(content: readonly ContentBlock[]): string {
  const parts: string[] = []
  for (const block of content) {
    switch (block.type) {
      case 'text':
        parts.push(block.text)
        break
      case 'image':
        parts.push(`[image ${block.attachment.attachmentId}]`)
        break
      case 'file':
        parts.push(`[file ${block.attachment.name}]`)
        break
      default:
        break
    }
  }
  return parts.join('\n')
}

/** Parse the raw arguments string a harness tool-call block carries.
 * @param raw - JSON string produced by the model or restored from history.
 * @returns the parsed object; an empty object when the text is not a JSON object, because the
 *   provider rejects a function call whose arguments are not an object.
 */
function parseArguments(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch (_malformedArguments) {
    return {}
  }
}

/** Wrap one tool result as the provider's `function` content: a JSON object serialized into a string.
 * @param text - the tool's textual result.
 * @returns the text unchanged when it already is a JSON object, otherwise a `{ result }` wrapper.
 */
function wrapResult(text: string): string {
  if (text.length === 0) return JSON.stringify({ result: '' })
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return text
  } catch (_notJson) {
    // Plain text is the common case; fall through to the wrapper.
  }
  return JSON.stringify({ result: text })
}

/** Map declared tools onto the provider's function schema.
 * @param tools - active tool declarations of this step.
 * @returns provider function declarations; empty when the step exposes no tools.
 */
function functionsOf(tools: readonly ToolSchema[] | undefined): WireFunction[] {
  if (tools === undefined) return []
  return tools.map(tool => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  }))
}

/**
 * Build the request body for one model call.
 * @param options - the assembled harness request.
 * @param resolved - deployment facts of this configuration generation.
 * @param model - the exact advertised model entry, already carrying fallback capacities.
 * @returns a provider-ready body with the system message first and every call answered.
 * @throws LlmError when the request carries no message the provider can accept.
 */
export function serialize(
  options: GenerateOptions<string>,
  resolved: ResolvedOptions,
  model: Required<ModelEntry>,
): WireChatRequest {
  const systemParts: string[] = []
  const messages: WireMessage[] = []

  for (let position = 0; position < options.messages.length; position += 1) {
    const message = options.messages[position]
    if (message === undefined) break
    switch (message.role) {
      case 'system':
      case 'developer':
        systemParts.push(textOf(message.content))
        break
      case 'user':
        messages.push({ role: 'user', content: textOf(message.content) })
        break
      case 'assistant': {
        const text = textOf(message.content)
        const calls = message.content.filter(block => block.type === 'tool-call')
        if (calls.length === 0) {
          messages.push({ role: 'assistant', content: text })
          break
        }
        // Results that follow this turn answer its calls in order. The provider
        // accepts one invocation per assistant message, so both the calls and
        // their answers expand into consecutive pairs.
        const results: string[] = []
        let next = position + 1
        for (;;) {
          const result = options.messages[next]
          if (result === undefined || result.role !== 'tool') break
          results.push(wrapResult(textOf(result.content)))
          next += 1
        }
        if (results.length > 0) position = next - 1
        calls.forEach((call, index) => {
          messages.push({
            role: 'assistant',
            content: index === 0 ? text : '',
            function_call: {
              name: call.name,
              arguments: parseArguments(call.arguments),
            } satisfies WireFunctionCall,
          })
          messages.push({ role: 'function', content: results[index] ?? MISSING_RESULT })
        })
        break
      }
      case 'tool':
        messages.push({ role: 'function', content: wrapResult(textOf(message.content)) })
        break
      default:
        break
    }
  }

  if (systemParts.length > 0) messages.unshift({ role: 'system', content: systemParts.join('\n\n') })
  if (messages.length === 0) {
    throw new LlmError('llm-gigachat: the request carries no message the provider accepts', 'INVALID_REQUEST')
  }

  // Every recorded invocation needs an answer, including one whose result the
  // log never recorded; the provider refuses the whole request otherwise.
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]
    if (message === undefined) break
    if (message.role !== 'assistant' || message.function_call === undefined) continue
    if (messages[index + 1]?.role === 'function') continue
    messages.splice(index + 1, 0, { role: 'function', content: MISSING_RESULT })
    index += 1
  }

  const functions = model.tools ? functionsOf(options.tools) : []
  return {
    model: model.id,
    messages,
    stream: true,
    ...functions.length === 0 ? {} : { functions, function_call: 'auto' },
    ...options.temperature === undefined && resolved.temperature === undefined
      ? {}
      : { temperature: options.temperature ?? resolved.temperature },
    max_tokens: options.maxTokens ?? model.maxTokens,
  }
}
