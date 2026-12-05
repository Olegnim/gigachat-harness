/** Normalize GigaChat HTTP failures into provider-neutral harness failures. */

import { LlmError, ProviderRequestId } from '@deepseek-ai/dsh-llm'
import type { BuiltinLlmFailureCode } from '@deepseek-ai/dsh-llm'

/** Read the provider-requested wait from a rejected response.
 * @param headers - headers of the rejected response.
 * @returns a positive delay in milliseconds for a numeric or HTTP-date Retry-After.
 */
export function retryAfterMs(headers?: Headers): number | undefined {
  const retry = headers?.get('retry-after')
  const delay = retry == null || retry.length === 0
    ? Number.NaN
    : /^\d+(?:\.\d+)?$/u.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now()
  return Number.isFinite(delay) && delay > 0 ? delay : undefined
}

/** Read a human-readable message from the provider's error envelope.
 * @param raw - decoded error body.
 * @returns the provider's own explanation, or an empty string.
 */
export function providerMessage(raw: unknown): string {
  if (typeof raw !== 'object' || raw === null) return ''
  const record = raw as Record<string, unknown>
  const details = record.error_details
  if (typeof details === 'object' && details !== null) {
    const userMessage = (details as Record<string, unknown>).user_message
    if (typeof userMessage === 'string' && userMessage.length > 0) return userMessage
  }
  const message = record.message
  return typeof message === 'string' ? message : ''
}

/** Classify one rejected request.
 * @param status - HTTP status.
 * @param body - decoded response body, when it parsed as JSON.
 * @param headers - response headers, for the retry delay and request id.
 * @returns a stable error the runtime and the retry policy can route on.
 */
export function providerError(status: number, body: unknown, headers?: Headers): LlmError {
  const text = providerMessage(body)
  const detail = text.toLowerCase()
  let code: BuiltinLlmFailureCode
  if (status === 401 || status === 403) code = 'AUTH'
  else if (status === 402) code = 'QUOTA'
  else if (status === 429) code = 'RATE_LIMIT'
  else if (status === 413) code = 'CONTEXT_WINDOW_EXCEEDED'
  else if (status === 422) {
    // The provider folds both malformed requests and oversized context into 422.
    code = /context|token|too long|размер/u.test(detail) ? 'CONTEXT_WINDOW_EXCEEDED' : 'INVALID_REQUEST'
  } else if (status === 400) code = 'INVALID_REQUEST'
  else if (status >= 500) code = 'SERVER'
  else code = `HTTP_${status}`
  const message = text.length > 0 ? text : `GigaChat request failed (${status})`
  const delay = retryAfterMs(headers)
  const requestId = headers?.get('x-request-id') ?? headers?.get('x-session-id')
  return new LlmError(message, code, {
    status,
    ...delay === undefined ? {} : { providerRetryAfterMs: delay },
    ...requestId === null || requestId === undefined || requestId.length === 0
      ? {}
      : { requestId: ProviderRequestId(requestId) },
  })
}
