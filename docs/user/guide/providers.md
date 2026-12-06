# Configure models

English | [中文](providers.zh.md)

This guide assumes you started the Web UI through the [root README](../../../README.md#run). Model changes take effect on the next request without restarting the server.

GigaChat Harness ships GigaChat as its only model route. **Settings → Models** is the GigaChat card: the authorization key, the access scope, the model catalog, and the deployment fields. There is no provider list to add to, no third-party catalog, and no custom-model form.

## Connect GigaChat

Create a GigaChat API project in the [GigaChat Studio account](https://developers.sber.ru/studio/workspaces/my-space/get/gigachat-api), then open **API settings → Get key**. The **Authorization Key** is a base64 string of the project's Client ID and Client Secret; Studio shows it once, together with both parts.

Open **Settings → Models**, paste the key into **Authorization key**, and select **Apply**. The key is stored write-only in `$DSH_HOME/.credentials.yaml` under the credential reference the profile names (`GIGACHAT_API_KEY` by default); the settings document keeps only that reference. A saved key is shown as a masked preview with **Replace API key** and **Clear API key**; the literal key is never read back into the page.

The **Access scope** select belongs to the tariff the key was issued for. Individual accounts use `GIGACHAT_API_PERS`, which is the default; business and corporate projects use `GIGACHAT_API_B2B` or `GIGACHAT_API_CORP`. The scope in the Studio project panel must match the one selected here.

The package bundles the Russian Trusted Root CA and Sub CA, so a fresh install reaches the API and OAuth endpoints without installing the ministry certificates in the operating system. Clearing **Trust the bundled Ministry of Digital Development certificates** in the advanced section disables that trust, and **Additional certificate chain** adds a PEM chain on top.

## Choose models

The **Models** checklist is the catalog this build ships. A checked model appears in the composer's model picker; an unchecked one does not. Each checked row also carries its **Max output tokens** cap, editable in `8192`, `8K`, or `1M` notation, used when a request does not set a cap. At least one model must stay checked.

| Model | Request ID | Context | Functions | Individual Freemium |
|---|---|---|---|---|
| GigaChat 2 Lite | `GigaChat-2` | 128K | yes | 250M tokens |
| GigaChat 2 Pro | `GigaChat-2-Pro` | 128K | yes | 40M tokens |
| GigaChat 2 Max | `GigaChat-2-Max` | 128K | yes | 25M tokens |
| GigaChat 3 Ultra | `GigaChat-3-Ultra` | 128K | yes | 50M tokens, individuals only |
| GigaChat 3 Pro | `GigaChat-3-Pro` | 128K | yes | not on the public page |

The API still accepts the earlier identifiers `GigaChat`, `GigaChat-Pro`, and `GigaChat-Max` for the Lite, Pro, and Max models; the key check below maps them to these entries.

## Check the key

**Fetch available models** asks `GET /models` with the endpoint shown on the card and the key in the form, or the stored key when the field is blank. Each catalog row is then marked **Available** or **Not available for this key**, which shows which models the tariff actually reaches. This is also the quickest way to confirm that a key, scope, and certificate are correct before writing a prompt.

The button waits until a key is stored or typed, and until an edited scope is applied, because the request carries the settled scope. A refused check reports the provider's own status beside the model list.

## Advanced settings

Expand **Advanced settings** to edit deployment facts:

- **Base URL** (`https://api.giga.chat/v1`) and **OAuth endpoint** (`https://ngw.devices.sberbank.ru:9443/api/v2/oauth`) for a proxy or a custom gateway.
- **Trust the bundled Ministry of Digital Development certificates**, cleared when the machine already trusts the chain through `NODE_EXTRA_CA_CERTS` or the OS.
- **Additional certificate chain**, a PEM path trusted on top of the bundled one. This is how a deployment adopts a newer ministry chain without waiting for a release.
- **Parallel requests**, one for the personal tariff; business and corporate tariffs may raise it.
- **Temperature**, empty to use the model default.

The generated [plugin configuration catalog](../../config-catalog.md#deepseek-aidsh-llm-gigachat) lists every supported field and default; the [adapter reference](../../../packages/llm/llm-gigachat/README.md) owns the request mapping, OAuth cache, and concurrency rules.

## Configure a headless profile

The Models page writes the same facts a profile can carry. A headless run supplies the key, or the client pair it is derived from, through environment variables whose names the profile configures:

```sh
$env:GIGACHAT_API_KEY       = '<authorization key from GigaChat Studio>'
```

```yaml
- name: '@deepseek-ai/dsh-llm-gigachat'
  config:
    authKeyEnv: GIGACHAT_API_KEY
    scope: GIGACHAT_API_PERS
    models:
      - id: GigaChat-2-Max
        maxTokens: 8192
      - id: GigaChat-3-Ultra
```

`models` narrows the shipped catalog; an id the catalog does not know is still sent, with the deployment's `defaultContextWindow` and `maxTokens`, but the Models page never offers it. `caFile` adds a PEM chain exactly like the advanced field, and `trustRussianRoots: false` turns the bundled chain off.

## Troubleshooting

- **`MISSING_CREDENTIAL`** — Enter the authorization key on the Models card, or export the referenced variable for a headless run.
- **The key check returns 401 or 403** — The key, the scope, and the project tariff disagree. Re-copy the Authorization Key from Studio and confirm the scope shown in the project panel matches the select.
- **The key check returns 429** — The tariff allows a limited number of parallel requests. Leave **Parallel requests** at 1 for an individual account and retry.
- **`CERTIFICATE_VERIFY_FAILED`** — The ministry chain is not trusted. Restore **Trust the bundled Ministry of Digital Development certificates**, or point **Additional certificate chain** at a current PEM chain.
- **A model answers `404 No such model`** — The key's tariff does not reach that model. Run **Fetch available models** and uncheck what it marks unavailable; GigaChat 3 Ultra is limited to individual accounts.
- **The model picker is empty** — Every catalog row was unchecked. Check at least one model and apply.
- **An applied scope did not take effect** — The card stores settings in the active profile patch; confirm the write succeeded in `$DSH_HOME/profiles/<profile>/cordis.patch.yml`, where it appears under `llm-gigachat`.
