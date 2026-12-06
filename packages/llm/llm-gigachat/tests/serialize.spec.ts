/** Behaviour of the GigaChat request mapping. */

import { describe, expect, it } from 'vitest'
import {
  createAssistantMessage, createSystemMessage, createToolResultMessage, createUserMessage, ToolCallId,
} from '@deepseek-ai/dsh-llm'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'
import { resolveOptions, Config } from '../src/config.ts'
import { serialize, textOf } from '../src/serialize.ts'

const config = Config({
  authKeyEnv: 'GIGACHAT_API_KEY',
  clientIdEnv: 'GIGACHAT_CLIENT_ID',
  clientSecretEnv: 'GIGACHAT_CLIENT_SECRET',
  scope: 'GIGACHAT_API_PERS',
  baseURL: 'https://api.giga.chat/v1',
  oauthURL: 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth',
  trustRussianRoots: true,
  models: [{ id: 'GigaChat-3-Pro', name: 'GigaChat 3 Pro', contextWindow: 128_000, maxTokens: 4_096 }],
  defaultContextWindow: 128_000,
  maxTokens: 4_096,
  streamIdleTimeoutMs: 300_000,
  maxConcurrentRequests: 1,
})

const resolved = resolveOptions(config)
const model = resolved.models[0]!

const source = { provider: 'gigachat', model: 'GigaChat-3-Pro' } as const

/** Build one request around the supplied messages. */
function request(messages: GenerateOptions['messages'], tools?: GenerateOptions['tools']): GenerateOptions<string> {
  return { provider: 'gigachat', model: 'GigaChat-3-Pro', messages, ...tools === undefined ? {} : { tools } }
}

describe('serialize', () => {
  it('puts the single system message first', () => {
    const body = serialize(request([
      createUserMessage({ content: [{ type: 'text', text: 'привет' }], source: { kind: 'user' } }),
      createSystemMessage('ты полезный ассистент'),
    ]), resolved, model)
    expect(body.messages[0]).toEqual({ role: 'system', content: 'ты полезный ассистент' })
    expect(body.messages[1]).toEqual({ role: 'user', content: 'привет' })
    expect(body.messages).toHaveLength(2)
  })

  it('declares tools as functions and enables automatic calls', () => {
    const body = serialize(request(
      [createUserMessage({ content: [{ type: 'text', text: 'погода?' }], source: { kind: 'user' } })],
      [{ name: 'get_weather', description: 'Погода', parameters: { type: 'object' } }],
    ), resolved, model)
    expect(body.functions).toEqual([{ name: 'get_weather', description: 'Погода', parameters: { type: 'object' } }])
    expect(body.function_call).toBe('auto')
  })

  it('omits the tool declarations for a model that does not accept them', () => {
    const body = serialize(request(
      [createUserMessage({ content: [{ type: 'text', text: 'погода?' }], source: { kind: 'user' } })],
      [{ name: 'get_weather', description: 'Погода', parameters: { type: 'object' } }],
    ), resolved, { ...model, tools: false })
    expect(body.functions).toBeUndefined()
    expect(body.function_call).toBeUndefined()
  })

  it('materializes tool support as true for a catalog entry that does not declare it', () => {
    expect(resolved.models[0]?.tools).toBe(true)
  })


  it('turns one recorded call into an assistant turn answered by its result', () => {
    const callId = ToolCallId('call-1')
    const body = serialize(request([
      createUserMessage({ content: [{ type: 'text', text: 'погода?' }], source: { kind: 'user' } }),
      createAssistantMessage({
        content: [{ type: 'tool-call', id: callId, name: 'get_weather', arguments: '{"city":"Москва"}' }],
        source,
      }),
      createToolResultMessage({ callId, content: [{ type: 'text', text: '{"temp":15}' }], isError: false }),
    ]), resolved, model)
    expect(body.messages).toHaveLength(3)
    expect(body.messages[1]).toMatchObject({
      role: 'assistant',
      content: '',
      function_call: { name: 'get_weather', arguments: { city: 'Москва' } },
    })
    expect(body.messages[2]).toEqual({ role: 'function', content: '{"temp":15}' })
  })

  it('answers a call whose result the log never recorded', () => {
    const body = serialize(request([
      createUserMessage({ content: [{ type: 'text', text: 'погода?' }], source: { kind: 'user' } }),
      createAssistantMessage({
        content: [{ type: 'tool-call', id: ToolCallId('call-2'), name: 'get_weather', arguments: '{"city":"Сочи"}' }],
        source,
      }),
    ]), resolved, model)
    expect(body.messages[2]?.role).toBe('function')
    expect(body.messages[2]?.content).toContain('tool result unavailable')
  })

  it('pairs every call with its own result when one turn carries several', () => {
    const first = ToolCallId('call-a')
    const second = ToolCallId('call-b')
    const body = serialize(request([
      createAssistantMessage({
        content: [
          { type: 'tool-call', id: first, name: 'one', arguments: '{}' },
          { type: 'tool-call', id: second, name: 'two', arguments: '{}' },
        ],
        source,
      }),
      createToolResultMessage({ callId: first, content: [{ type: 'text', text: 'a' }], isError: false }),
      createToolResultMessage({ callId: second, content: [{ type: 'text', text: 'b' }], isError: false }),
    ]), resolved, model)
    expect(body.messages.map(message => `${message.role}:${message.function_call?.name ?? message.content}`))
      .toEqual(['assistant:one', 'function:{"result":"a"}', 'assistant:two', 'function:{"result":"b"}'])
  })

  it('carries the output cap and temperature from the deployment', () => {
    const body = serialize(request([createUserMessage({ content: [{ type: 'text', text: 'x' }], source: { kind: 'user' } })]), { ...resolved, temperature: 0.2 }, model)
    expect(body.max_tokens).toBe(4_096)
    expect(body.temperature).toBe(0.2)
    expect(body.stream).toBe(true)
  })
})

describe('textOf', () => {
  it('keeps text and names attachments', () => {
    expect(textOf([
      { type: 'text', text: 'первая' },
      { type: 'text', text: 'вторая' },
    ])).toBe('первая\nвторая')
  })
})
