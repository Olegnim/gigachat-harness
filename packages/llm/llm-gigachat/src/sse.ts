/** SSE framing for GigaChat streamed answers, delegated to eventsource-parser. */

import { EventSourceParserStream } from 'eventsource-parser/stream'
import { LlmError } from '@deepseek-ai/dsh-llm'
import type { WireChatResponse } from './wire.ts'

/** Decode complete SSE frames without treating an unterminated tail as an event.
 *
 * @param body - provider response bytes.
 * @param signal - caller cancellation; the stream is abandoned when it aborts.
 * @returns decoded response frames, excluding the terminal `[DONE]` sentinel.
 */
export async function* parseSse(
  body: ReadableStream<BufferSource>,
  signal?: AbortSignal,
): AsyncGenerator<WireChatResponse> {
  const events = body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream())
  for await (const frame of events) {
    if (signal?.aborted === true) return
    if (frame.data === '[DONE]') return
    let raw: unknown
    try {
      raw = JSON.parse(frame.data)
    } catch (_invalidSseJson) {
      throw new LlmError('GigaChat stream contains invalid JSON', 'MALFORMED_RESPONSE')
    }
    if (typeof raw !== 'object' || raw === null) {
      throw new LlmError('GigaChat stream frame is not an object', 'MALFORMED_RESPONSE')
    }
    // The frame is a structural subset of the wire response: every field the
    // adapter reads is optional there, so the parsed object is one.
    yield raw
  }
}
