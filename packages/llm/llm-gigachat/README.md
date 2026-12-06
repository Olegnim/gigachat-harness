---
description: "Route harness conversations through GigaChat over OAuth Bearer tokens."
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-gigachat

English | [中文](README.zh.md)

## Summary

Provide the GigaChat chat-completions route for the harness LLM seam. The adapter registers the `gigachat` provider, resolves its OAuth client from named environment variables, streams answers over server-sent events, and maps model-declared function calls to harness tool calls. A deployment supplies the scope and the advertised catalog; the НУЦ Минцифры chain ships inside the package, and no credential value is ever stored in a profile.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The adapter speaks the provider's `/v1/chat/completions` dialect: OAuth Bearer authentication with a 30-minute token, streamed answers over server-sent events, model-declared function calls, and provider token accounting. It registers the `gigachat` route, so a request selects it with `provider: gigachat`.

```yaml
- name: '@deepseek-ai/dsh-llm-gigachat'
  config:
    authKeyEnv: GIGACHAT_API_KEY
    clientIdEnv: GIGACHAT_CLIENT_ID
    clientSecretEnv: GIGACHAT_CLIENT_SECRET
    scope: GIGACHAT_API_PERS
    caFile: 'C:\certs\russian-trusted-chain.pem'
```

The three credential fields are reference names, not values, so a profile file carries no secret. The Models page stores the GigaChat Studio authorization key (base64 `clientId:clientSecret`) under the `authKeyEnv` reference; the adapter resolves that reference before every request and derives the Basic authorization from `clientIdEnv` and `clientSecretEnv` only when the key is absent. The package bundles the Russian Trusted Root CA and Sub CA and trusts them when `trustRussianRoots` is on: Node reads its own root store, not the OS one, so a fresh install reaches the endpoints only with that chain. `caFile` adds a PEM chain on top, which is how a deployment picks up a newer ministry chain without waiting for a release.

| Field | Default | Meaning |
|---|---|---|
| `authKeyEnv` | `GIGACHAT_API_KEY` | Credential reference holding the Studio authorization key |
| `clientIdEnv` | `GIGACHAT_CLIENT_ID` | Reference holding the OAuth client id, used when no authorization key is stored |
| `clientSecretEnv` | `GIGACHAT_CLIENT_SECRET` | Reference holding the OAuth client secret |
| `scope` | `GIGACHAT_API_PERS` | `GIGACHAT_API_PERS`, `GIGACHAT_API_B2B`, or `GIGACHAT_API_CORP` |
| `baseURL` | `https://api.giga.chat/v1` | API root; requests append `/chat/completions` |
| `oauthURL` | `https://ngw.devices.sberbank.ru:9443/api/v2/oauth` | Token endpoint |
| `trustRussianRoots` | `true` | Trust the bundled НУЦ Минцифры chain |
| `caFile` | absent | PEM chain added to the bundled and platform roots |
| `models` | GigaChat 2 Lite, 2 Pro, 2 Max, 3 Ultra, 3 Pro | Advertised catalog the GUI selects from; an entry's `tools: false` keeps that model tool-free |
| `defaultContextWindow` | `128000` | Capacity for an entry that declares none |
| `maxTokens` | `8192` | Output cap when neither the request nor the entry sets one |
| `temperature` | absent | Sampling temperature forwarded when set |
| `streamIdleTimeoutMs` | `300000` | Reserved for the idle budget of one stream read |
| `maxConcurrentRequests` | `1` | Model requests this route keeps in flight; later callers wait in arrival order |

## Understand the implementation

`serialize.ts` owns the two provider rules that dominate the mapping: the single system message must lead the array, and every assistant turn carrying `function_call` must be followed by a `function` result, or the provider rejects the whole request with 422. A recorded call whose result is missing from the log gets a placeholder result rather than failing the step.

`translate.ts` owns the response direction. Text arrives as successive deltas; a function call arrives whole, so it becomes one complete `tool-call` block. The provider reports prompt tokens including cached ones and a billable total with the cache already subtracted, so cached tokens move into `cacheReadTokens` and `inputTokens` reports the uncached part.

`oauth.ts` caches the access token per credential and endpoint generation and refreshes it ahead of its 30-minute expiry, so a turn never pays for a new token per request.

`trust.ts` merges the bundled ministry chain and any `caFile` chain into Node's process-wide roots once, without growing the list on later requests. `catalog.ts` owns the shipped model entries and the identifiers the API still accepts for each one, so the Models page and the model picker describe the same models. `discovery.ts` answers two questions for that page: the catalog, from a route-only request with no credential, and the models one key reaches, from `GET /models` with the entered or stored credential. The listing is narrowed to catalog entries, so the page never offers a model this build cannot describe.

`limiter.ts` bounds the route's parallel requests in arrival order. The default of one matches a personal tariff, which the provider answers with 429 beyond that; a business or corporate tariff raises `maxConcurrentRequests`. A caller aborted while it waits withdraws without consuming a slot, and a model entry with `tools: false` receives no function declarations in its request.

## Model Experience

### GigaChat request

#### What the model sees

The selected GigaChat model receives the harness system prompt, message history, tool schemas, and call configuration (`maxTokens`, `temperature`) without adapter-authored prompt prose. The adapter sends exactly one leading system message: several harness system blocks arrive as one joined message, because the provider rejects a system message anywhere else in the array. Every assistant turn carrying `function_call` is sent with one following `function` result; a recorded call whose result is missing from the transcript gets a placeholder result, and the transcript itself is not rewritten. Text and tool calls from prior turns are replayed verbatim. A model entry configured with `tools: false` receives no function declarations, so the model answers in text only.

#### Token effect

Provider tokenization governs exact text input. A request held by the route's concurrency gate costs no tokens until it is admitted. The provider reports the prompt total including cached tokens and a billable total that already subtracts them; the adapter moves the difference into cache-read usage, so a turn reports the uncached part as input and never double-counts a reused prefix. Generated tokens follow the request's `maxTokens` and `temperature`.

#### KV Cache effect

An unchanged assembled prefix is eligible for provider-side cache reuse, and the adapter reports the reuse in usage. Any change to the model route, system message, tool schemas, or history may prevent reuse from the first affected token. The OAuth token is refreshed ahead of expiry and is not part of the cached prefix, so an expiry between turns costs no cache.

### GigaChat response

#### What the model sees

Text deltas become successive text chunks; a function call arrives whole and becomes one complete `tool-call` block. A stream that ends without a finish reason surfaces as an incomplete answer rather than a silently truncated one.

#### Token effect

Generated tokens follow the request's `maxTokens` and `temperature`; only loop-retained blocks affect later input.

#### KV Cache effect

Loop-retained response blocks append to the next request and preserve its earlier reusable prefix; dropped blocks have no later cache effect. Changing the provider or model selects a different cache domain.

## Known Limitations and Deferred Work

- **Only the v1 dialect** — `/v2/chat/completions` (`tools[].functions.specifications`, `model_options.parallel_tool_calls`, `tool_state_id`) is not spoken, so parallel function calls are unavailable.
- **`functions_state_id` is not persisted** — a request that repeats a recorded call omits the state id. The provider accepts that history (verified against the live API), at some cost in continuation quality.
- **No image, file, or audio input** — `attachments` and `/files` are not wired; models advertise text input only.
- **`stop` sequences are dropped** — the v1 request schema has no field for them.
- **No idle watchdog yet** — `streamIdleTimeoutMs` is validated but not enforced; a stalled socket ends only through caller cancellation.
- **Degenerate replies are not retried** — a model that answers with a lone `<` sends that text to the caller; `llm-retry` retries failed requests, not meaningless ones.
- **The bundled chain has a validity window** — the Sub CA expires on 2027-03-06. A release replaces `trusted-ca.ts` from <https://www.gosuslugi.ru/crt>; until then a deployment can point `caFile` at a newer chain.

### Dev Note

The route exists so the harness can run against a domestically hosted model without a second adapter layer; it deliberately reuses the harness LLM seam's request and event vocabulary rather than introducing provider-specific blocks. The catalog ships in `catalog.ts` because `GET /models` discloses neither context capacities nor aliases; the `models` setting only narrows that catalog.
