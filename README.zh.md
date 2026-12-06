# GigaChat Harness

[English](README.md) | 中文

俄语版本：[README.ru.md](README.ru.md)。

GigaChat Harness 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`0.2.3-alpha.3`）的分支，新增了 **GigaChat** LLM 提供方，并重做了桌面外壳。它是一个 agent harness（智能体框架）：包含宿主进程与 Web/桌面 GUI、插件组合包、工具、会话以及提供方适配器。

本分支保留上游架构，并新增一个包：

- `packages/llm/llm-gigachat` — GigaChat 路由（`provider: gigachat`），使用 `/v1/chat/completions` 协议：OAuth Bearer 令牌（30 分钟，提前刷新）、SSE 流式输出、模型声明的函数调用、缓存 token 计数，以及内置的 НУЦ Минцифры CA 证书链。

在该包之外，本分支还把自身状态与已安装的 GigaChat Harness 隔离，并记录自己的传输诊断：

- 独立的 Harness home（Windows 上为 `%APPDATA%\GigaChat Harness\home`）与独立的 Electron profile，因此启动它不会改写已安装应用的会话、凭据或 `desktop` profile；
- `pnpm run diagnose:network`，把 DNS、TCP、TLS、Windows 临时端口池与最近的 `Tcpip` 4231/4266 事件探测做成独立命令；
- 重做过的桌面外壳（`GigaChat Harness.exe`，profile 为 `gigachat-desktop`）。

## 下载

预编译安装包发布在 [GitHub Releases](https://github.com/Olegnim/gigachat-harness/releases)：Windows x64 的 NSIS 安装包，以及 macOS arm64/x64 的磁盘映像。这些构建未签名，因此首次启动时 Windows SmartScreen 与 macOS Gatekeeper 会请求确认；未配置自动更新——安装新版本覆盖旧版本即可。本 README 其余部分介绍如何从源码构建。

## 环境要求

- **Node.js** `^24.22.3 || >=26.13.1`（见 `package.json` 的 `engines`）
- **pnpm** `11.28.5` — 由 `packageManager` 固定（`corepack enable pnpm`，或 `npm install -g pnpm@11.28.5`）
- Git for Windows（钩子通过 `sh` 运行）

`pnpm` 必须在 `PATH` 上：pre-push 钩子会通过 Git bash 运行 `pnpm run typecheck`，因此只存在于 `node_modules/.bin` 中的 pnpm 不足以执行 `git push`。

## 安装

```sh
pnpm install
```

`postinstall` 会安装 [lefthook](https://lefthook.dev) Git 钩子。

## 构建

```sh
pnpm run build           # artifacts (lib, runtime bundles, web) and the type check
pnpm run build:artifacts # artifacts only, no aggregate checks
```

`start:web` 与 `start:desktop` 使用已构建的产物，因此全新检出需要先构建一次；`dev:web` 会自行构建并监听改动。

## 配置 GigaChat

GigaChat Studio 的授权密钥可以直接填到 **Settings → Models**：页面以只写方式把它保存到 profile 凭据库的 `GIGACHAT_API_KEY` 下，适配器在每次请求前解析它，因此无需重启。Headless profile 也可以用环境变量提供同一密钥或组成它的 client 对，变量**名称**由配置指定：

```powershell
$env:GIGACHAT_API_KEY       = '<authorization key from GigaChat Studio>'
# or the pair the key is derived from:
$env:GIGACHAT_CLIENT_ID     = '<client id>'
$env:GIGACHAT_CLIENT_SECRET = '<client secret>'
```

本包内置 НУЦ Минцифры 证书链，因此全新安装无需配置证书。若部署方不信任该链，可关闭 `trustRussianRoots`、让 `caFile` 指向另一条 PEM 链（用于采用更新的部委证书链），或设置 `NODE_EXTRA_CA_CERTS`：

```yaml
- name: '@deepseek-ai/dsh-llm-gigachat'
  config:
    authKeyEnv: GIGACHAT_API_KEY
    clientIdEnv: GIGACHAT_CLIENT_ID
    clientSecretEnv: GIGACHAT_CLIENT_SECRET
    scope: GIGACHAT_API_PERS
    caFile: 'C:\certs\russian-trusted-chain.pem'
```

基础组合包已经挂载了 `llm-gigachat`，因此该片段只需提供部署事实、模型目录以及选中它的默认模型。把该文件传给要运行的 profile：

```sh
pnpm dsh --profile headless --patch ./gigachat.patch.yml "describe this repository"
```

## 配置 DeepSeek

本分支保留上游的 DeepSeek 路由（`deepseek-official` / `deepseek-flash`）。全新的分支 home 不含凭据：请在 Settings → Models 中添加，或在启动环境中导出 `DEEPSEEK_API_KEY`。`DEEPSEEK_BASE_URL` 可把路由指向兼容 OpenAI 的网关。

<a id="run"></a><a id="run-from-source"></a>

## 运行

先构建一次（见上），然后：

```sh
pnpm run start:web     # web GUI, prints http://127.0.0.1:3080/?token=...
pnpm run dev:web       # same, with the Vite dev server and hot reload

pnpm run dev:desktop   # Electron desktop shell (development)
pnpm run start:desktop # Electron desktop shell (built, no rebuild)
```

`start:web` 会打印带访问令牌的 URL；传入 `--no-open` 可保持浏览器不打开。

## 独立 Harness home

`start:web`、`dev:web` 与桌面外壳都会解析本分支自己的 home：Windows 上为 `%APPDATA%\GigaChat Harness\home`，macOS 上为 `~/Library/Application Support/GigaChat Harness/home`，Linux 上为 `$XDG_CONFIG_HOME/GigaChat Harness/home`。已安装的 GigaChat Harness 继续使用 `~/.dsh`，因此两种构建可以并排运行，而不共享会话、凭据、插件 profile 或 Electron 单实例锁。

模型 shell 导出的 `DSH_HOME` 会被有意忽略 — 它指向调用方自己的 home，而不是本分支的 home。要选择其他 home，请设置 `GIGACHAT_HARNESS_HOME`：

```powershell
$env:GIGACHAT_HARNESS_HOME = 'D:\Dev\gigachat-harness\.dsh-fork'
```

## 传输诊断

`pnpm run diagnose:network` 探测本地网络路径：DNS、TCP、TLS、Windows 临时端口池，以及最近的 `Tcpip` 4231/4266 事件。一行输出会列出每一层，因此连接被拒会显示为传输故障，而不是凭据或模型错误。

本分支不挂载任何 DeepSeek 适配器，因此不会自动把每次中断的快照写入 `<home>/logs/transport-diagnostics.log`。挂载带 `transportDiagnostics: true` 的 DeepSeek 路由的 profile 会恢复该记录；独立探测始终可用：

```powershell
pnpm run diagnose:network
```

结果会列出每一层（`dns=… tcp=… tls=…`）、端口池（`pool=used/16384+excl…`）以及最近的耗尽事件（`recent=4231@17:44:56`）。

## 检查

```sh
pnpm run typecheck     # also runs as the pre-push hook
pnpm run lint
pnpm test              # builds the native addon, then runs the unit suite
pnpm exec vitest run packages/llm/llm/tests/transport-probe.spec.ts
pnpm run doc-sync      # documentation gates
```

## 打包桌面应用

```sh
pnpm run package:desktop:win:x64:unsigned
```

解包后的应用写入 `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/win-unpacked/GigaChat Harness.exe`，NSIS 安装包位于同一目录，文件名为 `gigachat-harness-<version>-win-x64-unsigned.exe` — 文件名来自 `apps/desktop/scripts/electron-builder-config.mjs` 中的 `artifactName`。Windows 签名变量位于 `apps/desktop/config/windows-packaging/*.env.example`；把示例复制到机器的配置目录，并让真实文件留在 Git 之外。

打包会在开始前探测工具链，并要求 `PATH` 中存在 PowerShell 7（`pwsh`）：它用于编译 NSIS 辅助程序并校验 Authenticode 签名。若 PowerShell 7 是在终端启动之后安装的，该终端看不到它——在此窗口执行 `$env:PATH = "$env:LOCALAPPDATA\Programs\PowerShell\7;$env:PATH"`（默认的当前用户安装目录），或重启资源管理器/系统以永久生效。此外还需要带 C++ 工作负载的 Visual Studio Build Tools 和系统 `tar`；Node 低于 `^24.22.3` 时 pnpm 只会给出警告。

## 与上游同步

```sh
git remote add upstream https://github.com/deepseek-ai/deepseek-harness.git
git fetch upstream --tags
git merge 0.2.3-alpha.3   # or the tag this fork tracks
```

把本分支特有的提交放在最后：`packages/llm/llm-gigachat`、`packages/llm/llm-deepseek`、`apps/desktop` 与 `scripts/`。

## 目录结构

| 路径 | 内容 |
| --- | --- |
| `apps/cli` | `dsh` CLI 入口 |
| `apps/desktop` | Electron 外壳、打包与签名脚本 |
| `apps/web` | Web GUI 前端 |
| `packages/*` | 宿主、客户端、LLM、工具与插件包 |
| `scripts/` | 源码启动封装与传输诊断探测 |
| `vendor/*` | 内置的上游包 |
| `docs/` | 架构说明与指南 |
| `lefthook.yml` | Git 钩子（pre-commit、pre-push） |

## 安全

不要把 `.env` 文件、凭据、证书或本地缓存提交到仓库；`.gitignore` 已经排除 `.env`、`apps/desktop/.env.windows`、`apps/desktop/*.p12`、`.dsh-fork/` 和 `.agent-cache/`。分支 home 中保存着 `.credentials.yaml`；不要把它放进与他人共享的备份。请私下报告漏洞，而不要开公开 issue。
