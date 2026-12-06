---
kind: upgrade-guide
description: "The base profile no longer mounts the pi-ai multi-provider adapter, so third-party model routes leave the picker and the Models page."
---

# Third-party model routes are disabled

English | [中文](guide.zh.md)

## Change

The `llm-pi-ai` row in `@deepseek-ai/dsh-base` now ships with `disabled: true`, and `@deepseek-ai/dsh-web-app` configures `ui-settings-models` with `providerDirectory: false`. A profile built on those bundles no longer registers the OpenAI, Anthropic, Bedrock, and other catalog routes that a previous patch configured under `llm-pi-ai.providers`, and the Models page offers no add-provider flow. GigaChat is the only model route the product mounts.

Anyone who configured a third-party provider through the Models page or a profile patch observes the loss: its models leave the composer, and its row leaves the Models page.

## Migration

1. To keep a gateway configured under `llm-pi-ai`, re-enable the adapter in `$DSH_HOME/profiles/<profile>/cordis.patch.yml`:

   ```yaml
   - id: llm-pi-ai
     disabled: false
   ```

   The existing `providers` section then serves again, and the page's add flow stays off.
2. Confirm that the provider's models return to the model picker and that a request using one succeeds.
3. To adopt the GigaChat-only page instead, leave the row disabled. Stored `llm-pi-ai` settings stay in the file and do not affect GigaChat.
