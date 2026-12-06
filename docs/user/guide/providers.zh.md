# 配置模型

[English](providers.md) | 中文

本指南假定你已按照[根 README](../../../README.zh.md#run) 启动 Web UI。模型更改会在下一次请求时生效，无需重启服务器。

GigaChat Harness 只提供 GigaChat 一条模型路由。**设置 → 模型**就是 GigaChat 卡片：授权密钥、访问范围、模型目录与部署字段。这里没有可添加的提供商列表、没有第三方目录，也没有自定义模型表单。

## 连接 GigaChat

在 [GigaChat Studio 账号](https://developers.sber.ru/studio/workspaces/my-space/get/gigachat-api)中创建 GigaChat API 项目，然后打开 **API 设置 → 获取密钥**。**授权密钥**（Authorization Key）是项目 Client ID 与 Client Secret 的 base64 字符串；Studio 只会显示一次，并同时给出这两部分。

打开**设置 → 模型**，把密钥粘贴到**授权密钥**并选择**保存**。密钥以只写方式存入 `$DSH_HOME/.credentials.yaml`，位于 profile 指定的凭据引用之下（默认 `GIGACHAT_API_KEY`）；设置文档只保留该引用。已保存的密钥显示为掩码预览，并提供**更换 API 密钥**和**清除 API 密钥**；页面永远不会读回密钥原文。

**访问范围**选择框对应密钥签发时的资费。个人账号使用 `GIGACHAT_API_PERS`（默认值）；企业与公司项目使用 `GIGACHAT_API_B2B` 或 `GIGACHAT_API_CORP`。Studio 项目面板中的 Scope 必须与此处选择一致。

本包内置 Russian Trusted Root CA 与 Sub CA，因此全新安装无需在操作系统中安装部委证书即可访问 API 与 OAuth 端点。在高级设置中清除**信任内置的俄罗斯数字发展部证书**会关闭这份信任；**附加证书链**可在其之上加入 PEM 链。

## 选择模型

**模型**清单就是本版本随包发布的目录。勾选的模型会出现在输入框的模型选择器中，未勾选的不显示。每个勾选行还带有自己的**最大输出令牌数**上限，可用 `8192`、`8K` 或 `1M` 记法编辑，在请求未设置上限时使用。至少必须保留一个勾选的模型。

| 模型 | 请求 ID | 上下文 | 函数 | 个人 Freemium |
|---|---|---|---|---|
| GigaChat 2 Lite | `GigaChat-2` | 128K | 是 | 2.5 亿 token |
| GigaChat 2 Pro | `GigaChat-2-Pro` | 128K | 是 | 4000 万 token |
| GigaChat 2 Max | `GigaChat-2-Max` | 128K | 是 | 2500 万 token |
| GigaChat 3 Ultra | `GigaChat-3-Ultra` | 128K | 是 | 5000 万 token，仅个人 |
| GigaChat 3 Pro | `GigaChat-3-Pro` | 128K | 是 | 公开页面未列出 |

API 仍接受 Lite、Pro、Max 的旧标识符 `GigaChat`、`GigaChat-Pro` 与 `GigaChat-Max`；下方的密钥检查会把它们映射到这些条目。

## 检查密钥

**获取可用模型**会带上卡片显示的端点与表单中的密钥（字段为空时使用已保存的密钥）访问 `GET /models`。随后每个目录行会被标记为**可用**或**此密钥不可用**，从而显示该资费实际能访问哪些模型。这也是在写提示词之前确认密钥、范围与证书是否正确的最快方式。

该按钮会等到已保存或已输入密钥，并等到修改后的范围已保存，因为请求携带已生效的范围。被拒绝的检查会在模型列表旁报告提供方自己的状态。

## 高级设置

展开**高级设置**可编辑部署事实：

- **API 根地址**（`https://api.giga.chat/v1`）与 **OAuth 端点**（`https://ngw.devices.sberbank.ru:9443/api/v2/oauth`），用于代理或自定义网关。
- **信任内置的俄罗斯数字发展部证书**：当机器已通过 `NODE_EXTRA_CA_CERTS` 或操作系统信任该链时清除。
- **附加证书链**：在内置链之上信任的 PEM 路径。部署方据此无需等待新版本即可采用更新的部委证书链。
- **并行请求数**：个人资费为 1；商业与企业资费可以调高。
- **温度**：留空则使用模型默认值。

生成的[插件配置目录](../../config-catalog.zh.md#deepseek-aidsh-llm-gigachat)列出所有支持的字段与默认值；[适配器参考](../../../packages/llm/llm-gigachat/README.zh.md)负责请求映射、OAuth 缓存与并发规则。

## 配置无界面 profile

Models 页面写入的事实与 profile 可以携带的内容相同。无界面运行通过 profile 配置的环境变量提供密钥，或提供用于派生它的客户端对：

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

`models` 会收窄随包目录；目录不认识的 id 仍会发送，并使用部署的 `defaultContextWindow` 与 `maxTokens`，但 Models 页面从不会提供它。`caFile` 与高级字段一样加入 PEM 链，`trustRussianRoots: false` 会关闭内置链。

## 故障排查

- **`MISSING_CREDENTIAL`** — 在 Models 卡片中输入授权密钥，或为无界面运行导出所引用的变量。
- **密钥检查返回 401 或 403** — 密钥、范围与项目资费不一致。重新从 Studio 复制授权密钥，并确认项目面板中的 Scope 与选择框一致。
- **密钥检查返回 429** — 该资费限制了并行请求数。个人账号请把**并行请求数**保持为 1 后重试。
- **`CERTIFICATE_VERIFY_FAILED`** — 部委证书链未受信任。恢复**信任内置的俄罗斯数字发展部证书**，或将**附加证书链**指向最新的 PEM 链。
- **模型返回 `404 No such model`** — 该密钥的资费无法访问该模型。运行**获取可用模型**并取消勾选被标记为不可用的模型；GigaChat 3 Ultra 仅限个人账号。
- **模型选择器为空** — 所有目录行都被取消勾选。至少勾选一个模型并保存。
- **保存的范围未生效** — 卡片会把设置写入当前 profile 补丁；在 `$DSH_HOME/profiles/<profile>/cordis.patch.yml` 中确认写入成功，它出现在 `llm-gigachat` 之下。
