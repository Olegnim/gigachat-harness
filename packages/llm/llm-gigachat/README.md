# @deepseek-ai/dsh-llm-gigachat

GigaChat provider route for the DeepSeek Harness LLM seam.

The adapter speaks the provider's `/v1/chat/completions` dialect: OAuth Bearer
authentication with a 30-minute token, streamed answers over server-sent events,
model-declared function calls, and provider token accounting. It registers the
`gigachat` route, so a request selects it with `provider: gigachat`.

## Use this package

```yaml
- name: '@deepseek-ai/dsh-llm-gigachat'
  config:
    clientIdEnv: GIGACHAT_CLIENT_ID
    clientSecretEnv: GIGACHAT_CLIENT_SECRET
    scope: GIGACHAT_API_PERS
    caFile: 'C:\certs\russian-trusted-chain.pem'
```

Both credentials are environment-variable names, not values, so a profile file
carries no secret. `caFile` adds the НУЦ Минцифры chain on top of the platform
roots; Node does not read the Windows certificate store, so a machine without
that chain installed must set it (or `NODE_EXTRA_CA_CERTS`).

| Field | Default | Meaning |
|---|---|---|
| `clientIdEnv` | `GIGACHAT_CLIENT_ID` | Environment variable holding the OAuth client id |
| `clientSecretEnv` | `GIGACHAT_CLIENT_SECRET` | Environment variable holding the OAuth client secret |
| `scope` | `GIGACHAT_API_PERS` | `GIGACHAT_API_PERS`, `GIGACHAT_API_B2B`, or `GIGACHAT_API_CORP` |
| `baseURL` | `https://api.giga.chat/v1` | API root; requests append `/chat/completions` |
| `oauthURL` | `https://ngw.devices.sberbank.ru:9443/api/v2/oauth` | Token endpoint |
| `caFile` | absent | PEM chain added to the platform roots |
| `models` | GigaChat 3 Pro, 3 Ultra, 2 Max | Advertised catalog the GUI selects from |
| `defaultContextWindow` | `128000` | Capacity for an entry that declares none |
| `maxTokens` | `8192` | Output cap when neither the request nor the entry sets one |
| `temperature` | absent | Sampling temperature forwarded when set |
| `streamIdleTimeoutMs` | `300000` | Reserved for the idle budget of one stream read |

## Understand the implementation

`serialize.ts` owns the two provider rules that dominate the mapping: the single
system message must lead the array, and every assistant turn carrying
`function_call` must be followed by a `function` result, or the provider rejects
the whole request with 422. A recorded call whose result is missing from the log
gets a placeholder result rather than failing the step.

`translate.ts` owns the response direction. Text arrives as successive deltas; a
function call arrives whole, so it becomes one complete `tool-call` block. The
provider reports prompt tokens including cached ones and a billable total with
the cache already subtracted, so cached tokens move into `cacheReadTokens` and
`inputTokens` reports the uncached part.

## Known Limitations and Deferred Work

- **Only the v1 dialect** — `/v2/chat/completions` (`tools[].functions.specifications`, `model_options.parallel_tool_calls`, `tool_state_id`) is not spoken, so parallel function calls are unavailable.
- **`functions_state_id` is not persisted** — a request that repeats a recorded call omits the state id. The provider accepts that history (verified against the live API), at some cost in continuation quality.
- **No image, file, or audio input** — `attachments` and `/files` are not wired; models advertise text input only.
- **`stop` sequences are dropped** — the v1 request schema has no field for them.
- **No idle watchdog yet** — `streamIdleTimeoutMs` is validated but not enforced; a stalled socket ends only through caller cancellation.
