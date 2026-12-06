---
kind: upgrade-guide
description: "GigaChat 的目录默认值、新会话模型与证书信任对未显式配置它们的 profile 发生变化。"
---

# GigaChat 默认值现在对应文档中的模型

[English](guide.md) | 中文

## 变更

`llm-gigachat.models` 的默认值变更为本版本随包发布的五个模型——`GigaChat-2`、`GigaChat-2-Pro`、`GigaChat-2-Max`、`GigaChat-3-Ultra` 与 `GigaChat-3-Pro`，此前默认只有 `GigaChat-3-Pro`、`GigaChat-3-Ultra`、`GigaChat-2-Max` 三项。`agent-default-model` 与 ACP 条目现在选择 `GigaChat-2-Max`，而不是 `GigaChat-3-Pro`。

`llm-gigachat` 还新增了默认值为 `true` 的 `trustRussianRoots`，并内置 Russian Trusted Root CA 与 Sub CA。已经提供 `caFile` 的部署会继续在该链之上叠加；依赖操作系统安装证书的部署不受影响，因为内置根证书是追加而非替换。

显式固定了 `models`、`caFile` 或默认模型的 profile 不会看到变化。

## 迁移

1. 若要保留此前的目录，请在 profile 补丁中显式列出：

   ```yaml
   - id: llm-gigachat
     config:
       models:
         - id: GigaChat-3-Pro
         - id: GigaChat-3-Ultra
         - id: GigaChat-2-Max
   ```

2. 若要让新会话继续使用 `GigaChat-3-Pro`，请在默认模型行中设置：

   ```yaml
   - id: agent-default-model
     config:
       provider: gigachat
       model: GigaChat-3-Pro
   ```

3. 若要停止信任内置链，请在 `llm-gigachat.config` 下设置 `trustRussianRoots: false`，改为在操作系统中安装证书。
4. 确认输入框列出预期模型、新会话以预期模型打开，并且请求能访问 API 而不出现证书错误。
