---
description: "通过 OAuth Bearer 令牌把 harness 会话路由到 GigaChat。"
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-gigachat

[English](README.md) | 中文

## 概述

为 harness 的 LLM seam 提供 GigaChat chat-completions 路由。适配器注册 `gigachat` 提供方，从命名环境变量解析 OAuth 客户端，通过 server-sent events 流式返回答案，并把模型声明的函数调用映射为 harness 工具调用。部署方提供作用域、对外公布的模型目录，以及可选的 НУЦ Минцифры 证书链；配置文件永不保存凭据值。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与待完成工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

适配器使用提供方的 `/v1/chat/completions` 方言：OAuth Bearer 认证与 30 分钟令牌、基于 server-sent events 的流式回答、模型声明的函数调用，以及提供方 token 计量。它注册 `gigachat` 路由，因此请求以 `provider: gigachat` 选择它。

```yaml
- name: '@deepseek-ai/dsh-llm-gigachat'
  config:
    clientIdEnv: GIGACHAT_CLIENT_ID
    clientSecretEnv: GIGACHAT_CLIENT_SECRET
    scope: GIGACHAT_API_PERS
    caFile: 'C:\certs\russian-trusted-chain.pem'
```

两个凭据都是环境变量名而非值，因此配置文件不携带密钥。`caFile` 在平台根证书之上加入 НУЦ Минцифры 证书链；Node 不读取 Windows 证书存储，所以未安装该链的机器必须设置它（或设置 `NODE_EXTRA_CA_CERTS`）。

| 字段 | 默认值 | 含义 |
|---|---|---|
| `clientIdEnv` | `GIGACHAT_CLIENT_ID` | 保存 OAuth 客户端 id 的环境变量 |
| `clientSecretEnv` | `GIGACHAT_CLIENT_SECRET` | 保存 OAuth 客户端密钥的环境变量 |
| `scope` | `GIGACHAT_API_PERS` | `GIGACHAT_API_PERS`、`GIGACHAT_API_B2B` 或 `GIGACHAT_API_CORP` |
| `baseURL` | `https://api.giga.chat/v1` | API 根地址；请求追加 `/chat/completions` |
| `oauthURL` | `https://ngw.devices.sberbank.ru:9443/api/v2/oauth` | 令牌端点 |
| `caFile` | 无 | 加入平台根证书的 PEM 链 |
| `models` | GigaChat 3 Pro、3 Ultra、2 Max | GUI 可选的对外模型目录；条目设为 `tools: false` 时该模型不携带工具 |
| `defaultContextWindow` | `128000` | 未声明容量条目的回退值 |
| `maxTokens` | `8192` | 请求与条目都未设置时的输出上限 |
| `temperature` | 无 | 设置后转发的采样温度 |
| `streamIdleTimeoutMs` | `300000` | 预留给单次流读取的空闲预算 |
| `maxConcurrentRequests` | `1` | 该路由同时保持的模型请求数；后续调用者按到达顺序等待 |

<a id="understand-the-implementation"></a>
## 理解实现

`serialize.ts` 负责两条支配映射的提供方规则：唯一的系统消息必须位于数组首位，且每个带 `function_call` 的助手轮次后面必须跟一个 `function` 结果，否则提供方会以 422 拒绝整个请求。会话日志中缺失结果的已记录调用会得到占位结果，而不是让该步骤失败。

`translate.ts` 负责响应方向。文本以连续增量到达；函数调用整体到达，因此成为一个完整的 `tool-call` 块。提供方报告的 prompt token 包含缓存部分，同时给出已扣除缓存的计费总量，因此缓存 token 移入 `cacheReadTokens`，`inputTokens` 只报告未缓存部分。

`oauth.ts` 按凭据与端点代次缓存访问令牌，并在 30 分钟到期前刷新，因此一轮对话不会为每个请求重新获取令牌。

`limiter.ts` 按到达顺序限制该路由的并行请求。默认值 1 对应个人版配额，超出后提供方会以 429 应答；企业版或公司版配额应调高 `maxConcurrentRequests`。等待中被中止的调用者会退出队列且不占用槽位，`tools: false` 的模型条目收到的请求不含函数声明。

<a id="model-experience"></a>
## 模型体验

### GigaChat 请求

#### 模型看到什么

选定的 GigaChat 模型收到 harness 系统提示、消息历史、工具 schema 与调用配置（`maxTokens`、`temperature`），不含适配器编写的提示文本。适配器只发送一条位于首位的系统消息：多个 harness 系统块合并为一条消息，因为提供方拒绝位于数组其他位置的系统消息。每个带 `function_call` 的助手轮次都会附带一个 `function` 结果；会话日志中缺失结果的已记录调用会得到占位结果，日志本身不会被改写。此前轮次的文本与工具调用按原样重放。配置为 `tools: false` 的模型条目不会收到函数声明，因此模型只以文本作答。

#### Token 影响

确切文本输入由提供方分词决定。被该路由并发闸门暂持的请求在获准前不产生 token。提供方报告的 prompt 总量包含缓存 token，并给出已扣除缓存的计费总量；适配器把差值记入缓存读取用量，因此一轮只把未缓存部分计为输入，且不会对复用的前缀重复计数。生成的 token 遵循请求的 `maxTokens` 与 `temperature`。

#### KV Cache 影响

未变化的组装前缀可被提供方侧缓存复用，适配器在用量中报告该复用。模型路由、系统消息、工具 schema 或历史的任何变化都可能从首个受影响 token 起阻断复用。OAuth 令牌在到期前刷新，且不属于缓存前缀，因此轮次之间的令牌过期不产生缓存代价。

### GigaChat 响应

#### 模型看到什么

文本增量成为连续文本块；函数调用整体到达并成为一个完整的 `tool-call` 块。缺少结束原因就中止的流会表现为不完整答案，而不是被静默截断的答案。

#### Token 影响

生成的 token 遵循请求的 `maxTokens` 与 `temperature`；只有循环保留的块会影响后续输入。

#### KV Cache 影响

循环保留的响应块追加到下一次请求并保留其先前可复用前缀；被丢弃的块不影响后续缓存。切换提供方或模型会选中另一个缓存域。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与待完成工作

- **仅支持 v1 方言** — 不支持 `/v2/chat/completions`（`tools[].functions.specifications`、`model_options.parallel_tool_calls`、`tool_state_id`），因此无法并行函数调用。
- **`functions_state_id` 未持久化** — 重复已记录调用的请求会省略 state id。提供方接受该历史（已对线上 API 验证），代价是续写质量略有下降。
- **无图片、文件或音频输入** — 未接入 `attachments` 与 `/files`；模型只声明文本输入。
- **`stop` 序列被丢弃** — v1 请求 schema 没有对应字段。
- **尚无空闲看门狗** — `streamIdleTimeoutMs` 会校验但未强制执行；停滞的套接字只能由调用方取消结束。
- **不重试退化回复** — 只回答一个 `<` 的模型会把该文本原样交给调用方；`llm-retry` 重试失败请求，而非无意义回复。

<a id="dev-note"></a>
### 开发备注

该路由让 harness 无需第二层适配器即可运行在本地托管的模型上；它刻意复用 harness LLM seam 的请求与事件词汇，而不引入提供方专用块。模型目录属于部署配置而非代码：机器只公布其资费实际提供的模型。
