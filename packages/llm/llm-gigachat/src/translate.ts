/**
 * Translate GigaChat stream frames into the harness chunk protocol.
 *
 * Observed provider behaviour that shapes this file: text arrives as successive
 * `delta.content` frames, while a function call arrives whole — name and parsed
 * arguments in a single frame that also carries `finish_reason` — so a tool call
 * is emitted as a complete block rather than incrementally.
 */

import { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { FinishReason, StreamChunk, TokenUsage } from '@deepseek-ai/dsh-llm'
import type { WireChatResponse, WireMessage, WireUsage } from './wire.ts'

/** Map one provider finish reason onto the harness vocabulary.
 * @param reason - provider `finish_reason`; absent means the stream ended without one.
 * @returns the harness reason; refusals surface as terminal failures rather than a silent stop.
 */
export function finishOf(reason: string | undefined): FinishReason {
  switch (reason) {
    case undefined:
    case 'stop':
      return { kind: 'stop' }
    case 'length':
      return { kind: 'max-tokens' }
    case 'function_call':
      return { kind: 'tool-calls' }
    case 'blacklist':
    case 'request_blacklist':
    case 'request_whitelist':
    case 'request_filter':
    case 'response_blacklist':
    case 'content_filter':
      return {
        kind: 'error',
        failure: {
          message: `GigaChat refused the request or the answer (${reason})`,
          code: 'CONTENT_REFUSED',
        },
      }
    case 'error':
    case 'function_call_error':
      return {
        kind: 'error',
        failure: {
          message: 'GigaChat produced invalid function arguments',
          code: 'INVALID_REQUEST',
        },
      }
    default:
      return { kind: 'stop' }
  }
}

/** Convert provider usage into the harness counters.
 *
 * The provider reports prompt tokens including cached ones, and a billable
 * total with the cache already subtracted; the harness needs disjoint counters,
 * so the cached part moves into its own field.
 *
 * @param usage - provider accounting.
 * @returns disjoint harness counters.
 */
export function usageOf(usage: WireUsage): TokenUsage {
  const prompt = usage.prompt_tokens ?? 0
  const completion = usage.completion_tokens ?? 0
  const cached = Math.min(usage.precached_prompt_tokens ?? 0, prompt)
  return {
    inputTokens: prompt - cached,
    outputTokens: completion,
    totalTokens: prompt + completion,
    ...cached > 0 ? { cacheReadTokens: cached } : {},
  }
}

/** Emit the complete tool-call block one provider frame carries.
 * @param delta - the assistant delta holding the invocation.
 * @param index - block position after the text block.
 * @returns the block's three protocol chunks.
 */
export function callChunks(delta: WireMessage, index: number): StreamChunk[] {
  const call = delta.function_call
  if (call === undefined) return []
  const id = ToolCallId(call.id ?? `gigachat-call-${index}`)
  const args = JSON.stringify(call.arguments ?? {})
  return [
    { type: 'block-start', index, blockType: 'tool-call' },
    { type: 'tool-call-delta', index, id, name: call.name, argumentsDelta: args },
    { type: 'block-end', index, block: { type: 'tool-call', id, name: call.name, arguments: args } },
  ]
}

/**
 * Turn decoded provider frames into harness chunks.
 * @param frames - decoded SSE frames of one streamed answer.
 * @returns chunks in protocol order: text, tool calls, usage, then one terminal finish.
 */
export async function* translate(frames: AsyncIterable<WireChatResponse>): AsyncGenerator<StreamChunk> {
  let text = ''
  let textOpen = false
  let blockIndex = 0
  let finishReason: string | undefined
  let usage: WireUsage | undefined

  for await (const frame of frames) {
    for (const choice of frame.choices ?? []) {
      const delta = choice.delta ?? choice.message
      if (delta !== undefined) {
        const content = delta.content ?? ''
        if (content.length > 0) {
          if (!textOpen) {
            textOpen = true
            yield { type: 'block-start', index: 0, blockType: 'text' }
          }
          text += content
          yield { type: 'text-delta', index: 0, text: content }
        }
        if (delta.function_call !== undefined) {
          blockIndex += 1
          yield* callChunks(delta, blockIndex)
        }
      }
      if (choice.finish_reason !== undefined) finishReason = choice.finish_reason
    }
    if (frame.usage !== undefined) usage = frame.usage
  }

  if (textOpen) yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  if (usage !== undefined) yield { type: 'usage', usage: usageOf(usage) }
  yield { type: 'finish', reason: finishOf(finishReason) }
}
