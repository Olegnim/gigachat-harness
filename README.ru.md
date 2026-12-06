# GigaChat Harness

[English](README.md) | [中文](README.zh.md) | Русский

GigaChat Harness — форк [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`0.2.3-alpha.3`) с добавленным LLM-провайдером **GigaChat** и перебрендированной десктопной оболочкой. Это agent harness (каркас для агентов): хост-процесс, Web/десктопный GUI, наборы плагинов, инструменты, сессии и адаптеры провайдеров.

Форк сохраняет архитектуру апстрима и добавляет один пакет:

- `packages/llm/llm-gigachat` — маршрут GigaChat (`provider: gigachat`) на диалекте `/v1/chat/completions`: OAuth Bearer-токены (30 минут, обновляются до истечения), SSE-стриминг, объявленные моделью вызовы функций, учёт кэшированных токенов и встроенная цепочка CA НУЦ Минцифры.

Помимо этого пакета форк держит своё состояние отдельно от установленного GigaChat Harness и записывает собственную диагностику транспорта:

- свой Harness home (`%APPDATA%\GigaChat Harness\home` в Windows) и свой Electron-профиль, поэтому запуск не перезаписывает сессии, учётные данные и профиль `desktop` установленного приложения;
- один локальный сетевой снимок на каждый сбой транспорта DeepSeek в `<home>/logs/transport-diagnostics.log`;
- `pnpm run diagnose:network` — та же проба отдельной командой;
- перебрендированную десктопную оболочку (`GigaChat Harness.exe`, профиль `gigachat-desktop`).

## Скачать

Готовые установщики приложены к [GitHub Releases](https://github.com/Olegnim/gigachat-harness/releases): установщик NSIS для Windows x64 и образы дисков для macOS arm64/x64. Сборки без подписи, поэтому Windows SmartScreen и macOS Gatekeeper попросят подтверждение при первом запуске; автообновление не настроено — более новый релиз ставится поверх старого. Дальше в README описана сборка из исходников.

## Требования

- **Node.js** `^24.22.3 || >=26.13.1` (см. `engines` в `package.json`)
- **pnpm** `11.28.5` — версия закреплена в `packageManager` (`corepack enable pnpm` или `npm install -g pnpm@11.28.5`)
- Git for Windows (хуки выполняются через `sh`)

`pnpm` должен быть в `PATH`: pre-push-хук запускает `pnpm run typecheck` через Git bash, поэтому pnpm, доступного только в `node_modules/.bin`, для `git push` недостаточно.

## Установка

```sh
pnpm install
```

`postinstall` устанавливает Git-хуки [lefthook](https://lefthook.dev).

## Сборка

```sh
pnpm run build           # artifacts (lib, runtime bundles, web) and the type check
pnpm run build:artifacts # artifacts only, no aggregate checks
```

`start:web` и `start:desktop` используют уже собранные артефакты, поэтому свежему клону нужна одна сборка; `dev:web` собирает и следит за изменениями сам.

## Настройка GigaChat

Ключ авторизации из GigaChat Studio проще всего вставить в **Settings → Models**: страница сохраняет его в закрытое хранилище профиля под ссылкой `GIGACHAT_API_KEY`, а адаптер читает его перед каждым запросом — перезапуск не нужен. Headless-профиль получает тот же ключ, или пару `client_id`/`client_secret`, из переменных окружения, **имена** которых заданы конфигурацией:

```powershell
$env:GIGACHAT_API_KEY       = '<authorization key from GigaChat Studio>'
# или пара, из которой ключ собирается:
$env:GIGACHAT_CLIENT_ID     = '<client id>'
$env:GIGACHAT_CLIENT_SECRET = '<client secret>'
```

Пакет включает цепочку НУЦ Минцифры, поэтому свежая установка не требует настройки сертификатов. Если развёртывание ей не доверяет, отключите `trustRussianRoots`, укажите в `caFile` другую PEM-цепочку (так подхватывается обновлённая цепочка министерства) или задайте `NODE_EXTRA_CA_CERTS`:

```yaml
- name: '@deepseek-ai/dsh-llm-gigachat'
  config:
    authKeyEnv: GIGACHAT_API_KEY
    clientIdEnv: GIGACHAT_CLIENT_ID
    clientSecretEnv: GIGACHAT_CLIENT_SECRET
    scope: GIGACHAT_API_PERS
    caFile: 'C:\certs\russian-trusted-chain.pem'
```

Базовый набор уже монтирует `llm-gigachat`, поэтому патч задаёт только факты развёртывания, каталог моделей и модель, которая его выбирает. Передайте файл профилю, который запускаете:

```sh
pnpm dsh --profile headless --patch ./gigachat.patch.yml "describe this repository"
```

## Настройка DeepSeek

Форк сохраняет маршруты DeepSeek из апстрима (`deepseek-official` / `deepseek-flash`). В новом home форка нет учётных данных: добавьте их в Settings → Models или экспортируйте `DEEPSEEK_API_KEY` в окружении запуска. `DEEPSEEK_BASE_URL` направляет маршруты на OpenAI-совместимый шлюз.

<a id="run"></a><a id="run-from-source"></a>

## Запуск

Соберите один раз (см. выше), затем:

```sh
pnpm run start:web     # web GUI, prints http://127.0.0.1:3080/?token=...
pnpm run dev:web       # same, with the Vite dev server and hot reload

pnpm run dev:desktop   # Electron desktop shell (development)
pnpm run start:desktop # Electron desktop shell (built, no rebuild)
```

`start:web` печатает URL с токеном доступа; `--no-open` оставляет браузер закрытым.

## Отдельный Harness home

`start:web`, `dev:web` и десктопная оболочка используют собственный home форка: `%APPDATA%\GigaChat Harness\home` в Windows, `~/Library/Application Support/GigaChat Harness/home` в macOS и `$XDG_CONFIG_HOME/GigaChat Harness/home` в Linux. Установленный GigaChat Harness продолжает использовать `~/.dsh`, поэтому обе сборки работают рядом, не разделяя сессии, учётные данные, профили плагинов и блокировку единственного экземпляра Electron.

`DSH_HOME`, экспортируемый модел-шеллом Harness, игнорируется намеренно — он указывает на home вызывающей стороны, а не этого форка. Чтобы выбрать другой home, задайте `GIGACHAT_HARNESS_HOME`:

```powershell
$env:GIGACHAT_HARNESS_HOME = 'D:\Dev\gigachat-harness\.dsh-fork'
```

## Диагностика транспорта

`DeepSeek Messages transport failed` означает, что HTTP-стек отклонил запрос до любого ответа API: разрешение имени, отказ в соединении, сбой TLS или исчерпание пула эфемерных портов. Это не ошибка учётных данных или модели — те сообщают `MISSING_CREDENTIAL`, `RATE_LIMIT` или `SERVER`.

Маршруты DeepSeek записывают один ограниченный локальный снимок на каждый сбой (`transportDiagnostics: true` в базовом наборе): DNS, TCP, TLS, пул эфемерных портов Windows и последние события `Tcpip` 4231/4266 — в `<home>/logs/transport-diagnostics.log`. `pnpm run diagnose:network` запускает ту же пробу по требованию, в том числе рядом с установленным релизом, который причину не записывает:

```powershell
pnpm run diagnose:network
Get-Content "$env:APPDATA\GigaChat Harness\home\logs\transport-diagnostics.log" -Tail 5
```

Однострочный результат называет каждый слой (`dns=… tcp=… tls=…`), пул портов (`pool=used/16384+excl…`) и последние события исчерпания (`recent=4231@17:44:56`).

## Проверки

```sh
pnpm run typecheck     # also runs as the pre-push hook
pnpm run lint
pnpm test              # builds the native addon, then runs the unit suite
pnpm exec vitest run packages/llm/llm/tests/transport-probe.spec.ts
pnpm run doc-sync      # documentation gates
```

## Сборка десктопного приложения

```sh
pnpm run package:desktop:win:x64:unsigned
```

Распакованное приложение пишется в `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/win-unpacked/GigaChat Harness.exe`, установщик NSIS лежит рядом как `gigachat-harness-<version>-win-x64-unsigned.exe` — имя файла берётся из `artifactName` в `apps/desktop/scripts/electron-builder-config.mjs`. Переменные подписи Windows находятся в `apps/desktop/config/windows-packaging/*.env.example`; скопируйте пример в каталог конфигурации машины, а настоящий файл держите вне Git.

Упаковка проверяет тулчейн до начала сборки и требует PowerShell 7 (`pwsh`) в `PATH`: он компилирует хелпер NSIS и проверяет подписи Authenticode. PowerShell 7, установленный после запуска терминала, для него не виден — выполните `$env:PATH = "$env:LOCALAPPDATA\Programs\PowerShell\7;$env:PATH"` (каталог установки по умолчанию для текущего пользователя) в этом окне либо перезапустите Explorer или систему, чтобы исправить навсегда. Также нужны Visual Studio Build Tools с workload C++ и системный `tar`; Node старее `^24.22.3` даёт только предупреждение pnpm.

## Синхронизация с апстримом

```sh
git remote add upstream https://github.com/deepseek-ai/deepseek-harness.git
git fetch upstream --tags
git merge 0.2.3-alpha.3   # or the tag this fork tracks
```

Держите специфичные для форка коммиты последними: `packages/llm/llm-gigachat`, `packages/llm/llm-deepseek`, `apps/desktop` и `scripts/`.

## Структура

| Путь | Содержимое |
| --- | --- |
| `apps/cli` | точка входа CLI `dsh` |
| `apps/desktop` | Electron-оболочка, упаковка, скрипты подписи |
| `apps/web` | фронтенд Web GUI |
| `packages/*` | пакеты хоста, клиента, LLM, инструментов и плагинов |
| `scripts/` | обёртки запуска из исходников и проба диагностики транспорта |
| `vendor/*` | вендорные пакеты апстрима |
| `docs/` | заметки об архитектуре и руководства |
| `lefthook.yml` | Git-хуки (pre-commit, pre-push) |

## Безопасность

Никогда не коммитьте файлы `.env`, учётные данные, сертификаты и локальные кэши; `.gitignore` уже исключает `.env`, `apps/desktop/.env.windows`, `apps/desktop/*.p12`, `.dsh-fork/` и `.agent-cache/`. Home форка содержит `.credentials.yaml`; не кладите его в общие резервные копии. О проблемах безопасности сообщайте приватно, а не публичным issue.
