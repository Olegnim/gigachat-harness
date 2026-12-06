# GigaChat Harness

English | [中文](README.zh.md)

Русская версия: [README.ru.md](README.ru.md).

GigaChat Harness is a fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`0.2.3-alpha.3`) with an added **GigaChat** LLM provider and a rebranded desktop shell. It is an agent harness: a host process plus a web/desktop GUI, plugin bundles, tools, sessions, and provider adapters.

The fork keeps the upstream architecture and adds one package:

- `packages/llm/llm-gigachat` — a GigaChat route (`provider: gigachat`) speaking the `/v1/chat/completions` dialect: OAuth Bearer tokens (30 min, refreshed ahead of expiry), SSE streaming, model-declared function calls, cached-token accounting, and a bundled НУЦ Минцифры CA chain.

Beyond that package the fork keeps its state separate from an installed GigaChat Harness and records its own transport diagnostics:

- its own Harness home (`%APPDATA%\GigaChat Harness\home` on Windows) and Electron profile, so launching it never rewrites the installed application's sessions, credentials, or `desktop` profile;
- `pnpm run diagnose:network`, a standalone probe of DNS, TCP, TLS, the Windows ephemeral port pool, and recent `Tcpip` 4231/4266 events;
- a rebranded desktop shell (`GigaChat Harness.exe`, profile `gigachat-desktop`).

## Download

Prebuilt installers are attached to [GitHub Releases](https://github.com/Olegnim/gigachat-harness/releases): a Windows x64 NSIS installer and macOS arm64/x64 disk images. They are unsigned, so Windows SmartScreen and macOS Gatekeeper ask for confirmation on first launch, and automatic updates are not configured — install a newer release over the old one. The rest of this README describes building from source.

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

The GigaChat Studio authorization key can be entered in **Settings → Models**: the page stores it write-only in the profile credential store under `GIGACHAT_API_KEY`, and the adapter resolves it before every request, so no restart is needed. A headless profile supplies the same key, or the client pair it is derived from, through environment variables whose **names** are configured:

```powershell
$env:GIGACHAT_API_KEY       = '<authorization key from GigaChat Studio>'
# or the pair the key is derived from:
$env:GIGACHAT_CLIENT_ID     = '<client id>'
$env:GIGACHAT_CLIENT_SECRET = '<client secret>'
```

The package bundles the НУЦ Минцифры chain, so a fresh install needs no certificate setup. A deployment that does not trust it can clear `trustRussianRoots`, point `caFile` at another PEM chain (the way to adopt a newer ministry chain), or set `NODE_EXTRA_CA_CERTS`:

```yaml
- name: '@deepseek-ai/dsh-llm-gigachat'
  config:
    authKeyEnv: GIGACHAT_API_KEY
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

The upstream DeepSeek adapters stay in the workspace, but this fork mounts neither in its profiles: Settings → Models offers GigaChat only. A profile that wants a DeepSeek route adds @deepseek-ai/dsh-llm-deepseek-api-key itself and selects provider: deepseek-official; that adapter reads DEEPSEEK_API_KEY and DEEPSEEK_BASE_URL from the launching environment.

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

`start:web`, `dev:web`, and the desktop shell resolve this fork's own home: `%APPDATA%\GigaChat Harness\home` on Windows, `~/Library/Application Support/GigaChat Harness/home` on macOS, and `$XDG_CONFIG_HOME/GigaChat Harness/home` on Linux. An installed GigaChat Harness keeps using `~/.dsh`, so both builds run side by side without sharing sessions, credentials, plugin profiles, or the Electron single-instance lock.

`DSH_HOME` exported by a Harness model shell is ignored on purpose — it names the caller's home, not this fork's. Set `GIGACHAT_HARNESS_HOME` to choose another home:

```powershell
$env:GIGACHAT_HARNESS_HOME = 'D:\Dev\gigachat-harness\.dsh-fork'
```

## Transport diagnostics

`pnpm run diagnose:network` probes the local network path: DNS, TCP, TLS, the Windows ephemeral port pool, and recent `Tcpip` 4231/4266 events. One line names each layer, so a refused connection reads as a transport failure instead of a credential or model error.

This fork mounts no DeepSeek adapter, so the automatic per-outage snapshots into `<home>/logs/transport-diagnostics.log` are not recorded. A profile that mounts a DeepSeek route with `transportDiagnostics: true` restores them; the standalone probe always runs:

```powershell
pnpm run diagnose:network
```

The result names each layer (`dns=… tcp=… tls=…`), the port pool (`pool=used/16384+excl…`), and recent exhaustion events (`recent=4231@17:44:56`).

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

The unpacked application is written to `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/win-unpacked/GigaChat Harness.exe`, with the NSIS installer beside it as `gigachat-harness-<version>-win-x64-unsigned.exe` — the file name comes from `artifactName` in `apps/desktop/scripts/electron-builder-config.mjs`. Windows signing variables live in `apps/desktop/config/windows-packaging/*.env.example`; copy the example to the machine configuration directory and keep the real file outside Git.

Packaging probes the toolchain before it starts and requires PowerShell 7 (`pwsh`) on `PATH`: it compiles the NSIS helper and checks Authenticode signatures. A PowerShell 7 installed after the terminal started stays invisible to it — run `$env:PATH = "$env:LOCALAPPDATA\Programs\PowerShell\7;$env:PATH"` (the default per-user install directory) in that window, or restart Explorer or Windows for a permanent fix. The probe also needs Visual Studio Build Tools with the C++ workload and the system `tar`; a Node older than `^24.22.3` only makes pnpm warn.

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
