/**
 * Access-token acquisition and refresh for GigaChat's OAuth endpoint.
 *
 * The provider issues a 30-minute Bearer token in exchange for the base64
 * "clientId:clientSecret" authorization key; concurrent callers share one
 * acquisition, and a token is reused until shortly before it expires.
 */

import { randomUUID } from 'node:crypto'
import { LlmError } from '@deepseek-ai/dsh-llm'
import type { BuiltinLlmFailureCode } from '@deepseek-ai/dsh-llm'
import { fetch, type Dispatcher } from 'undici'

/** Facts one token request needs. */
export interface OAuthSettings {
  /** Token endpoint. */
  oauthURL: string
  /** Access scope sent on the token request. */
  scope: string
  /** Client id from the deployment environment. */
  clientId: string
  /** Client secret from the deployment environment. */
  clientSecret: string
}

/** One usable access token and the instant it stops being usable. */
export interface AccessToken {
  /** Bearer token value. */
  readonly token: string
  /** Epoch milliseconds at which the provider expires the token. */
  readonly expiresAt: number
}

/** Renew this long before the provider's own expiry, covering clock skew and request time. */
const REFRESH_MARGIN_MS = 60_000

/** Fallback lifetime when the provider omits `expires_at`; the documented lifetime is 30 minutes. */
const FALLBACK_LIFETIME_MS = 25 * 60_000

/** Read one string field from an untrusted JSON object. */
function textField(source: Record<string, unknown>, name: string): string | undefined {
  const value = source[name]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** Read one numeric field from an untrusted JSON object. */
function numberField(source: Record<string, unknown>, name: string): number | undefined {
  const value = source[name]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * One token cache for one credential generation.
 *
 * A failed acquisition clears the pending request so the next caller retries
 * instead of re-reading the same rejection.
 */
export class TokenSource {
  private cached: AccessToken | undefined
  private pending: Promise<AccessToken> | undefined

  /**
   * @param dispatcher - transport carrying the trusted certificate chain, or undefined for the default agent.
   */
  constructor(private readonly dispatcher: () => Dispatcher | undefined) {}

  /** Resolve a currently valid token, acquiring one when the cache is empty or near expiry.
   * @param settings - endpoint, scope, and client facts of this generation.
   * @param signal - caller cancellation for the acquisition this call may start.
   * @returns a token usable for the following request.
   */
  async token(settings: OAuthSettings, signal?: AbortSignal): Promise<AccessToken> {
    const cached = this.cached
    if (cached !== undefined && cached.expiresAt - REFRESH_MARGIN_MS > Date.now()) return cached
    if (this.pending === undefined) {
      this.pending = this.request(settings, signal).finally(() => { this.pending = undefined })
    }
    const token = await this.pending
    this.cached = token
    return token
  }

  /**
   * Exchange the client credential for one access token.
   * @param settings - endpoint, scope, and client facts of this generation.
   * @param signal - caller cancellation.
   * @returns the acquired token.
   */
  private async request(settings: OAuthSettings, signal?: AbortSignal): Promise<AccessToken> {
    const basic = Buffer.from(`${settings.clientId}:${settings.clientSecret}`, 'utf8').toString('base64')
    const dispatcher = this.dispatcher()
    let response
    try {
      response = await fetch(settings.oauthURL, {
        method: 'POST',
        headers: {
          authorization: `Basic ${basic}`,
          rquid: randomUUID(),
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: new URLSearchParams({ scope: settings.scope }).toString(),
        ...signal === undefined ? {} : { signal },
        ...dispatcher === undefined ? {} : { dispatcher },
      })
    } catch (error) {
      if (signal?.aborted === true) throw new LlmError('GigaChat token request aborted', 'ABORTED', { cause: error })
      throw new LlmError('GigaChat token endpoint is unreachable', 'TRANSPORT', { cause: error })
    }
    if (!response.ok) {
      const status = response.status
      const code: BuiltinLlmFailureCode = status === 401 || status === 403 ? 'AUTH' : status === 429 ? 'RATE_LIMIT' : `HTTP_${status}`
      throw new LlmError(`GigaChat token request failed (${status})`, code, { status })
    }
    const raw: unknown = await response.json()
    if (typeof raw !== 'object' || raw === null) {
      throw new LlmError('GigaChat token response is not an object', 'MALFORMED_RESPONSE')
    }
    const record = raw as Record<string, unknown>
    const token = textField(record, 'access_token')
    if (token === undefined) throw new LlmError('GigaChat token response carries no access_token', 'MALFORMED_RESPONSE')
    const expiresAt = numberField(record, 'expires_at') ?? Date.now() + FALLBACK_LIFETIME_MS
    return { token, expiresAt }
  }
}
