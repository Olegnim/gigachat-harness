---
kind: upgrade-guide
description: "基础 profile 不再挂载 pi-ai 多提供商适配器，第三方模型路由会从模型选择器和 Models 页面消失。"
---

# 第三方模型路由被停用

[English](guide.md) | 中文

## 变更

`@deepseek-ai/dsh-base` 中的 `llm-pi-ai` 行现在以 `disabled: true` 发布，且 `@deepseek-ai/dsh-web-app` 为 `ui-settings-models` 配置了 `providerDirectory: false`。基于这些 bundle 的 profile 不再注册此前补丁在 `llm-pi-ai.providers` 下配置的 OpenAI、Anthropic、Bedrock 等目录路由，Models 页面也不再提供添加提供商的流程。GigaChat 是本产品挂载的唯一模型路由。

此前通过 Models 页面或 profile 补丁配置过第三方提供商的用户会看到该变化：其模型从输入框消失，其行也从 Models 页面消失。

## 迁移

1. 若要保留在 `llm-pi-ai` 下配置的网关，请在 `$DSH_HOME/profiles/<profile>/cordis.patch.yml` 中重新启用适配器：

   ```yaml
   - id: llm-pi-ai
     disabled: false
   ```

   原有的 `providers` 配置随即恢复生效，页面的添加入口仍保持关闭。
2. 确认该提供商的模型回到模型选择器，并且使用其模型的请求能够成功。
3. 若要采用仅 GigaChat 的页面，请保持该行停用。已存储的 `llm-pi-ai` 设置仍留在文件中，且不会影响 GigaChat。
