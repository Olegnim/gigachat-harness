# GigaChat Harness

English | [中文](README.zh.md)

Русская версия: [README.ru.md](README.ru.md).

GigaChat Harness is a fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`0.2.3-alpha.3`) with an added **GigaChat** LLM provider and a rebranded desktop shell. It is an agent harness: a host process plus a web/desktop GUI, plugin bundles, tools, sessions, and provider adapters.

The fork keeps the upstream architecture and adds one package:

- `packages/llm/llm-gigachat` — a GigaChat route (`provider: gigachat`) speaking the `/v1/chat/completions` dialect: OAuth Bearer tokens (30 min, refreshed ahead of expiry), SSE streaming, model-declared function calls, cached-token accounting, and an optional НУЦ Минцифры CA chain.

Beyond that package the fork keeps its state separate from an installed DeepSeek Harness and records its own transport diagnostics:

- its own Harness home (`%APPDATA%\GigaChat Harness\home` on Windows) and Electron profile, so launching it never rewrites the installed application's sessions, credentials, or `desktop` profile;
- one local network snapshot per DeepSeek transport failure, written to `<home>/logs/transport-diagnostics.log`;
- `pnpm run diagnose:network`, the same probe as a standalone command;
- a rebranded desktop shell (`GigaChat Harness.exe`, profile `gigachat-desktop`).

## Requirements

- **Node.js** `^24.22.3 || >=26.13.1` (see `engines` in `package.json`)
- **pnpm** `11.28.5` — the version pinned by `packageManager` (`corepack enable pnpm`, or `npm install -g pnpm@11.28.5`)
- Git for Windows (hooks run through `sh`)

`pnpm` must be on `PATH`: the pre-push hook runs `pnpm run typecheck` through Git bash, so a pnpm that only exists in `node_modules/.bin` is not enough for `git push`.

## Install

```sh
pnpm install
```

`postinstall` installs the [lefthook](https://lefthook.dev) Git hooks.

## Build

```sh
pnpm run build           # artifacts (lib, runtime bundles, web) and the type check
pnpm run build:artifacts # artifacts only, no aggregate checks
```

`start:web` and `start:desktop` serve prebuilt artifacts, so a fresh checkout needs one build first; `dev:web` builds and watches by itself.

## Configure GigaChat

Credentials are never stored in the repository or in a profile file — the adapter reads environment variables whose **names** are configured:

```powershell
$env:GIGACHAT_CLIENT_ID     = '<client id from GigaChat Studio>'
$env:GIGACHAT_CLIENT_SECRET = '<client secret>'
$env:GIGACHAT_SCOPE         = 'GIGACHAT_API_PERS'   # or GIGACHAT_API_B2B / GIGACHAT_API_CORP
```

If the machine has no НУЦ Минцифры root chain installed, point the adapter at a PEM bundle (or set `NODE_EXTRA_CA_CERTS`):

```yaml
- name: '@deepseek-ai/dsh-llm-gigachat'
  config:
    clientIdEnv: GIGACHAT_CLIENT_ID
    clientSecretEnv: GIGACHAT_CLIENT_SECRET
    scope: GIGACHAT_API_PERS
    caFile: 'C:\certs\russian-trusted-chain.pem'
```

The base bundle already mounts `llm-gigachat`, so the patch only supplies deployment facts, its catalog, and the model that selects it. Pass the file to the profile you run:

```sh
pnpm dsh --profile headless --patch ./gigachat.patch.yml "describe this repository"
```

## Configure DeepSeek

The fork keeps the upstream DeepSeek routes (`deepseek-official` / `deepseek-flash`). A fresh fork home carries no credential: add one in Settings → Models, or export `DEEPSEEK_API_KEY` in the launching environment. `DEEPSEEK_BASE_URL` points the routes at an OpenAI-compatible gateway.

<a id="run"></a><a id="run-from-source"></a>

## Run

Build once (see above), then:

```sh
pnpm run start:web     # web GUI, prints http://127.0.0.1:3080/?token=...
pnpm run dev:web       # same, with the Vite dev server and hot reload

pnpm run dev:desktop   # Electron desktop shell (development)
pnpm run start:desktop # Electron desktop shell (built, no rebuild)
```

`start:web` prints the URL with its access token; pass `--no-open` to keep the browser closed.

## Separate Harness home

`start:web`, `dev:web`, and the desktop shell resolve this fork's own home: `%APPDATA%\GigaChat Harness\home` on Windows, `~/Library/Application Support/GigaChat Harness/home` on macOS, and `$XDG_CONFIG_HOME/GigaChat Harness/home` on Linux. An installed DeepSeek Harness keeps using `~/.dsh`, so both builds run side by side without sharing sessions, credentials, plugin profiles, or the Electron single-instance lock.

`DSH_HOME` exported by a Harness model shell is ignored on purpose — it names the caller's home, not this fork's. Set `GIGACHAT_HARNESS_HOME` to choose another home:

```powershell
$env:GIGACHAT_HARNESS_HOME = 'D:\Dev\gigachat-harness\.dsh-fork'
```

## Transport diagnostics

`DeepSeek Messages transport failed` means the HTTP stack rejected the request before any API response: name resolution, a refused connection, a TLS failure, or an exhausted ephemeral-port pool. It is not a credential or model error — those report `MISSING_CREDENTIAL`, `RATE_LIMIT`, or `SERVER`.

The DeepSeek routes record one bounded local snapshot per outage (`transportDiagnostics: true` in the base bundle): DNS, TCP, TLS, the Windows ephemeral port pool, and recent `Tcpip` 4231/4266 events, appended to `<home>/logs/transport-diagnostics.log`. `pnpm run diagnose:network` runs the same probe on demand, including beside an installed release that records no cause:

```powershell
pnpm run diagnose:network
Get-Content "$env:APPDATA\GigaChat Harness\home\logs\transport-diagnostics.log" -Tail 5
```

The one-line result names each layer (`dns=… tcp=… tls=…`), the port pool (`pool=used/16384+excl…`), and recent exhaustion events (`recent=4231@17:44:56`).

## Checks

```sh
pnpm run typecheck     # also runs as the pre-push hook
pnpm run lint
pnpm test              # builds the native addon, then runs the unit suite
pnpm exec vitest run packages/llm/llm/tests/transport-probe.spec.ts
pnpm run doc-sync      # documentation gates
```

## Package the desktop app

```sh
pnpm run package:desktop:win:x64:unsigned
```

The unpacked application is written to `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/win-unpacked/GigaChat Harness.exe`, with the NSIS installer beside it as `deepseek-harness-<version>-win-x64-unsigned.exe` — the file name comes from `artifactName` in `apps/desktop/scripts/electron-builder-config.mjs` and still carries the upstream name. Windows signing variables live in `apps/desktop/config/windows-packaging/*.env.example`; copy the example to the machine configuration directory and keep the real file outside Git.

## Sync with upstream

```sh
git remote add upstream https://github.com/deepseek-ai/deepseek-harness.git
git fetch upstream --tags
git merge 0.2.3-alpha.3   # or the tag this fork tracks
```

Keep the fork-specific commits last: `packages/llm/llm-gigachat`, `packages/llm/llm-deepseek`, `apps/desktop`, and `scripts/`.

## Layout

| Path | Contents |
| --- | --- |
| `apps/cli` | `dsh` CLI entry point |
| `apps/desktop` | Electron shell, packaging, signing scripts |
| `apps/web` | Web GUI frontend |
| `packages/*` | Host, client, LLM, tool and plugin packages |
| `scripts/` | source launch wrappers and the transport diagnostics probe |
| `vendor/*` | Vendored upstream packages |
| `docs/` | Architecture notes and guides |
| `lefthook.yml` | Git hooks (pre-commit, pre-push) |

## Security

Never commit `.env` files, credentials, certificates or local caches; `.gitignore` already excludes `.env`, `apps/desktop/.env.windows`, `apps/desktop/*.p12`, `.dsh-fork/` and `.agent-cache/`. The fork home holds `.credentials.yaml`; keep it out of backups shared with others. Report vulnerabilities privately instead of opening a public issue.
