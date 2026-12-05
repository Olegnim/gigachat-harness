/** Behaviour of the GigaChat stream translation. */

import { describe, expect, it } from 'vitest'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import { finishOf, translate, usageOf } from '../src/translate.ts'
import type { WireChatResponse } from '../src/wire.ts'

/** Feed a fixed frame list through the translator. */
async function run(frames: WireChatResponse[]): Promise<StreamChunk[]> {
  async function* source(): AsyncGenerator<WireChatResponse> {
    for (const frame of frames) yield frame
  }
  const chunks: StreamChunk[] = []
  for await (const chunk of translate(source())) chunks.push(chunk)
  return chunks
}

describe('translate', () => {
  it('streams text and closes the block before usage and finish', async () => {
    const chunks = await run([
      { choices: [{ index: 0, delta: { role: 'assistant', content: 'При' } }] },
      { choices: [{ index: 0, delta: { role: 'assistant', content: 'вет' } }] },
      {
        choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, precached_prompt_tokens: 0 },
      },
    ])
    expect(chunks.map(chunk => chunk.type)).toEqual([
      'block-start', 'text-delta', 'text-delta', 'block-end', 'usage', 'finish',
    ])
    expect(chunks[3]).toEqual({ type: 'block-end', index: 0, block: { type: 'text', text: 'Привет' } })
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'stop' } })
  })

  it('emits a whole tool-call block from one frame and finishes with tool-calls', async () => {
    const chunks = await run([
      {
        choices: [{
          index: 0,
          delta: {
            role: 'assistant',
            content: '',
            function_call: { id: 'call-9', name: 'read', arguments: { file_path: 'facts.txt' } },
          },
          finish_reason: 'function_call',
        }],
        usage: { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25, precached_prompt_tokens: 0 },
      },
    ])
    expect(chunks.map(chunk => chunk.type)).toEqual([
      'block-start', 'tool-call-delta', 'block-end', 'usage', 'finish',
    ])
    expect(chunks[1]).toMatchObject({ type: 'tool-call-delta', name: 'read', argumentsDelta: '{"file_path":"facts.txt"}' })
    expect(chunks[2]).toMatchObject({
      type: 'block-end',
      block: { type: 'tool-call', name: 'read', arguments: '{"file_path":"facts.txt"}' },
    })
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'tool-calls' } })
  })

  it('reports the cached prompt part separately from uncached input', () => {
    expect(usageOf({ prompt_tokens: 110, completion_tokens: 24, total_tokens: 134, precached_prompt_tokens: 49 }))
      .toEqual({ inputTokens: 61, outputTokens: 24, totalTokens: 134, cacheReadTokens: 49 })
    expect(usageOf({ prompt_tokens: 5, completion_tokens: 1 }))
      .toEqual({ inputTokens: 5, outputTokens: 1, totalTokens: 6 })
  })

  it('maps provider finish reasons onto the harness vocabulary', () => {
    expect(finishOf('length')).toEqual({ kind: 'max-tokens' })
    expect(finishOf('function_call')).toEqual({ kind: 'tool-calls' })
    expect(finishOf(undefined)).toEqual({ kind: 'stop' })
    expect(finishOf('blacklist')).toMatchObject({ kind: 'error', failure: { code: 'CONTENT_REFUSED' } })
    expect(finishOf('error')).toMatchObject({ kind: 'error', failure: { code: 'INVALID_REQUEST' } })
  })

  it('finishes cleanly when the stream ends without a reason', async () => {
    const chunks = await run([{ choices: [{ index: 0, delta: { role: 'assistant', content: 'ok' } }] }])
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'stop' } })
  })
})
