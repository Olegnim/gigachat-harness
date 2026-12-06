---
kind: upgrade-guide
description: "The GigaChat catalog default, the new-session model, and certificate trust change for profiles that never configured them."
---

# GigaChat defaults now name the documented models

English | [中文](guide.zh.md)

## Change

`llm-gigachat.models` defaults to the five models this build ships — `GigaChat-2`, `GigaChat-2-Pro`, `GigaChat-2-Max`, `GigaChat-3-Ultra`, and `GigaChat-3-Pro` — instead of the earlier three-entry `GigaChat-3-Pro`, `GigaChat-3-Ultra`, `GigaChat-2-Max`. `agent-default-model` and the ACP entry now select `GigaChat-2-Max` instead of `GigaChat-3-Pro`.

`llm-gigachat` also gains `trustRussianRoots`, defaulting to `true`, and bundles the Russian Trusted Root CA and Sub CA. A deployment that already supplied `caFile` keeps that chain on top; one that relied on operating-system installation is unaffected because the bundled roots are added, not replaced.

A profile that pinned `models`, `caFile`, or the default model observes no change.

## Migration

1. To keep the earlier catalog, list it explicitly in the profile patch:

   ```yaml
   - id: llm-gigachat
     config:
       models:
         - id: GigaChat-3-Pro
         - id: GigaChat-3-Ultra
         - id: GigaChat-2-Max
   ```

2. To keep `GigaChat-3-Pro` for new sessions, set it on the default-model row:

   ```yaml
   - id: agent-default-model
     config:
       provider: gigachat
       model: GigaChat-3-Pro
   ```

3. To distrust the bundled chain, set `trustRussianRoots: false` under `llm-gigachat.config` and keep the certificate in the operating system instead.
4. Confirm that the composer lists the intended models, that a new session opens with the intended model, and that a request reaches the API without a certificate error.
