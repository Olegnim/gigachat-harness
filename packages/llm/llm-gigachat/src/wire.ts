/**
 * GigaChat `/v1/chat/completions` wire vocabulary.
 *
 * The provider speaks a chat-completions dialect with two deviations the
 * adapter must handle: tool arguments arrive as a parsed object rather than a
 * JSON string, and a `function` result message carries no call id.
 */

/** One function invocation requested by the model. */
export interface WireFunctionCall {
  /** Provider call id; present on current responses, absent in some older ones. */
  id?: string
  /** Declared function name. */
  name: string
  /** Parsed arguments object, not a JSON string; absent when the provider omits them. */
  arguments?: Record<string, unknown>
}

/** One conversation message as the provider accepts it. */
export interface WireMessage {
  /** Author role; the provider knows no `developer` and no `tool` role on v1. */
  role: 'system' | 'user' | 'assistant' | 'function'
  /** Message text; an assistant turn that only calls a function sends an empty string, and a streamed fragment may omit it. */
  content?: string
  /** Invocation requested by this assistant turn. */
  function_call?: WireFunctionCall
  /** Correlates the following `function` result with this assistant turn. */
  functions_state_id?: string
}

/** One function declaration accepted by the provider. */
export interface WireFunction {
  /** Function name the model must reproduce. */
  name: string
  /** Natural-language description of what the function does. */
  description: string
  /** JSON Schema of the arguments object. */
  parameters: Record<string, unknown>
}

/** Request body of one model call. */
export interface WireChatRequest {
  /** Model id. */
  model: string
  /** Conversation history, system message first. */
  messages: WireMessage[]
  /** Whether the answer is streamed as server-sent events. */
  stream: boolean
  /** Declared functions; omitted when the step exposes none. */
  functions?: WireFunction[]
  /** Function-calling mode; `auto` lets the model decide. */
  function_call?: 'auto' | 'none'
  /** Sampling temperature. */
  temperature?: number
  /** Output cap. */
  max_tokens?: number
}

/** Token accounting reported by the provider. */
export interface WireUsage {
  /** Tokens in the request, cached ones included. */
  prompt_tokens?: number
  /** Tokens generated in the answer. */
  completion_tokens?: number
  /** Billable total after the provider subtracts cached prompt tokens. */
  total_tokens?: number
  /** Prompt tokens served from the provider's cache. */
  precached_prompt_tokens?: number
}

/** One answer hypothesis; `message` in a whole response, `delta` in a stream frame. */
export interface WireChoice {
  /** Complete answer of a non-streamed response. */
  message?: WireMessage
  /** Incremental answer fragment of a streamed response. */
  delta?: WireMessage
  /** Zero-based hypothesis index. */
  index?: number
  /** Why the hypothesis stopped; absent on intermediate frames. */
  finish_reason?: string
}

/** One response body or one stream frame. */
export interface WireChatResponse {
  /** Answer hypotheses. */
  choices?: WireChoice[]
  /** Creation time as a Unix timestamp. */
  created?: number
  /** Model and version that produced the answer. */
  model?: string
  /** Provider object tag; `chat.completions`. */
  object?: string
  /** Token accounting; on a stream it arrives with the terminal frame. */
  usage?: WireUsage
}
