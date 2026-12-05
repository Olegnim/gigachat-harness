# GigaChat Harness

GigaChat Harness is a fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)
(`0.2.3-alpha.3`) with an added **GigaChat** LLM provider and a rebranded desktop shell.
It is an agent harness: a host process plus a web/desktop GUI, plugin bundles, tools,
sessions, and provider adapters.

The fork keeps the upstream architecture and adds one package:

- `packages/llm/llm-gigachat` — a GigaChat route (`provider: gigachat`) speaking the
  `/v1/chat/completions` dialect: OAuth Bearer tokens (30 min, refreshed ahead of
  expiry), SSE streaming, model-declared function calls, cached-token accounting, and
  an optional НУЦ Минцифры CA chain.

## Requirements

- **Node.js** `^24.22.3 || >=26.13.1` (see `engines` in `package.json`)
- **pnpm** `11.28.5` — the version pinned by `packageManager`
  (`corepack enable pnpm`, or `npm install -g pnpm@11.28.5`)
- Git for Windows (hooks run through `sh`)

`pnpm` must be on `PATH`: the pre-push hook runs `pnpm run typecheck` through Git bash,
so a pnpm that only exists in `node_modules/.bin` is not enough for `git push`.

## Install

```sh
pnpm install
```

`postinstall` installs the [lefthook](https://lefthook.dev) Git hooks.

## Configure GigaChat

Credentials are never stored in the repository or in a profile file — the adapter reads
environment variables whose **names** are configured:

```powershell
$env:GIGACHAT_CLIENT_ID     = '<client id from GigaChat Studio>'
$env:GIGACHAT_CLIENT_SECRET = '<client secret>'
$env:GIGACHAT_SCOPE         = 'GIGACHAT_API_PERS'   # or GIGACHAT_API_B2B / GIGACHAT_API_CORP
```

If the machine has no НУЦ Минцифры root chain installed, point the adapter at a PEM
bundle (or set `NODE_EXTRA_CA_CERTS`):

```yaml
- name: '@deepseek-ai/dsh-llm-gigachat'
  config:
    clientIdEnv: GIGACHAT_CLIENT_ID
    clientSecretEnv: GIGACHAT_CLIENT_SECRET
    scope: GIGACHAT_API_PERS
    caFile: 'C:\certs\russian-trusted-chain.pem'
```

## Run

```sh
pnpm run start:web     # web GUI, prints http://127.0.0.1:<port>/?token=...
pnpm run dev:web       # same, with the Vite dev server and hot reload

pnpm run dev:desktop   # Electron desktop shell (development)
pnpm run start:desktop # Electron desktop shell (built)
```

## Checks

```sh
pnpm run typecheck     # also runs as the pre-push hook
pnpm run lint
pnpm test
```

## Package the desktop app

```sh
pnpm run package:desktop:win:x64:unsigned
```

The installer is written under `apps/desktop/.desktop-build/`. Windows signing
variables live in `apps/desktop/config/windows-packaging/*.env.example`; copy the
example to the machine configuration directory and keep the real file outside Git.

## Layout

| Path | Contents |
| --- | --- |
| `apps/cli` | `dsh` CLI entry point |
| `apps/desktop` | Electron shell, packaging, signing scripts |
| `apps/web` | Web GUI frontend |
| `packages/*` | Host, client, LLM, tool and plugin packages |
| `vendor/*` | Vendored upstream packages |
| `docs/` | Architecture notes and guides |
| `lefthook.yml` | Git hooks (pre-commit, pre-push) |

## Security

Never commit `.env` files, credentials, certificates or local caches; `.gitignore`
already excludes `.env`, `apps/desktop/.env.windows`, `apps/desktop/*.p12` and
`.agent-cache/`. Report vulnerabilities privately instead of opening a public issue.
