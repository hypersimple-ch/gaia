# Ready harnesses + memory plugins

Research snapshot: 2026-11-13. Primary docs/source inspection only; no installation, model run or runtime verification. Versions below are observed source/catalog versions, not independently verified npm publication versions. Human selection remains open.

## Practical recommendation

**There is no need to build a fresh agent loop to get Honcho or Hindsight.**

- **For a customizable TypeScript backend inside Hyperdesk: shortlist the full pi coding-agent SDK + the existing official memory extension.** `@earendil-works/pi-coding-agent` embeds the actual sessions/tools/compaction/extensions runtime, not merely `pi-ai` or the low-level `pi-agent-core`. Both Honcho and Hindsight already implement its extension surface. App embedding and extension initialization remain integration work, but the loop and memory adapter do not need rewriting. This is a recommendation for evaluation, not a tested Hyperdesk integration. [Pi SDK](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/sdk.md)
- **For an already-running general/persistent assistant: Hermes + either vendor-maintained provider is the most directly packaged match.** It already supplies terminal/Desktop interfaces, messaging gateway, schedules, subagents, skills and persistent memory; it is not restricted to coding. Its documented installation path selects an existing provider rather than building one. Whether to adopt that larger runtime or embed pi depends on whether Hyperdesk wants an assistant product backend or tighter in-process TypeScript ownership. [Hermes](https://github.com/NousResearch/hermes-agent), [providers](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/memory-providers.md)
- **DeepSeek Harness is also a real ready runtime with BOTH official memory plugins.** Honcho is not a custom-adapter gap: `@honcho-ai/dsh-honcho` exists. Hindsight supports dsh natively too. If its web/runtime/profile model appeals, install the existing plugins rather than rebuild its loop. [Honcho dsh](https://honcho.dev/docs/v3/guides/integrations/deepseek-harness), [Hindsight dsh](https://hindsight.vectorize.io/sdks/integrations/coding-agents#-deepseek-harness)

These are reusable runtime choices, not proof that a stock installation implements Hyperdesk's complete product lifecycle. Memory integration and product-specific identity/actions/accounting are separate concerns; that distinction does not justify writing a new loop.

## Availability matrix

“Official” here means **maintained by the memory vendor**, not necessarily bundled or authored by the harness team.

| Runtime and purpose | Hindsight | Honcho | What must be custom? |
|---|---|---|---|
| **pi full coding-agent SDK**: small, deeply extensible complete coding-oriented runtime; own UI/API can drive it | Vendor-maintained native extension in `@vectorize-io/hindsight-coding-agents` **0.8.7** source; native tools, not MCP | Vendor-maintained `@honcho-ai/pi-honcho` **1.0.0**, requires pi ≥1.0 | Application embedding/config and appropriate identity/session mapping, not the loop or basic memory connector. Headless compatibility of each selected plugin version must be exercised. |
| **DeepSeek Harness/dsh**: complete plugin-first runtime, Web/headless/SDK profiles, Cordis services | Same Hindsight package **0.8.7**, native Cordis plugin | Vendor-maintained `@honcho-ai/dsh-honcho` **0.1.4**, native Cordis configuration bundle | Hyperdesk-facing integration/profile. Neither memory connector needs writing. |
| **Deep Agents Dcode**: ready coding CLI/headless agent built on Deep Agents | Existing vendor-maintained native Agent Plugin: skill + lifecycle hooks + MCP tools | No dedicated Dcode/Deep Agents plugin verified in Honcho's current integration index | Do not mistake Dcode's packaged integration for a turnkey plugin in a custom Deep Agents application. |
| **Deep Agents library**: prebuilt planning/filesystem/subagent harness atop LangGraph | Official `hindsight-langgraph`: tools, automatic recall/retain nodes, BaseStore adapter; not a dedicated one-command Deep Agents app plugin | Official LangGraph tutorial/examples using Honcho SDK, not a packaged Deep Agents lifecycle adapter | App-level composition of existing tools/nodes or Honcho lifecycle calls; retain the existing Deep Agents loop. |
| **Mastra**: TypeScript agent/application framework; existing Hypermail engine per project context | No maintained dedicated adapter verified. Maintainer proposal explicitly directed to community module; closed pending review | No dedicated adapter verified in official index | SDK/MCP tools are reusable, but automatic lifecycle adapter is custom unless a concrete maintained package is subsequently identified. |
| **Hermes Agent**: complete persistent general assistant runtime + gateway/Desktop | Vendor-maintained provider in official Hermes catalog: **1.2.4**, commit `f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24` | Vendor-maintained provider in official Hermes catalog: **1.2.0**, commit `894b88321872e01702a1aa638ddfdde6ad60f173` | Existing provider installation/setup, not custom adapter. Exactly one external memory provider active per Hermes profile; built-in memory remains additive. |

Sources: [Hindsight package/version](https://github.com/vectorize-io/hindsight/blob/main/hindsight-integrations/coding-agents/package.json), [Honcho pi package](https://github.com/plastic-labs/pi-honcho/blob/main/package.json), [Honcho dsh package](https://github.com/plastic-labs/dsh-honcho/blob/main/package.json), [Hindsight integrations](https://hindsight.vectorize.io/integrations), [Honcho full index](https://honcho.dev/docs/llms.txt), [Honcho LangGraph](https://honcho.dev/docs/v3/guides/integrations/langgraph), [Hindsight LangGraph](https://hindsight.vectorize.io/sdks/integrations/langgraph), [Mastra issue resolution](https://github.com/mastra-ai/mastra/issues/18170#issuecomment-4798525783), [Hermes Hindsight catalog](https://github.com/NousResearch/hermes-agent/blob/main/plugin-catalog/hindsight.yaml), [Hermes Honcho catalog](https://github.com/NousResearch/hermes-agent/blob/main/plugin-catalog/honcho.yaml).

Hermes catalog marks both entries `tier: community` because they are externally maintained. That does **not** mean anonymous community adapters: their maintainers are Vectorize and Plastic Labs respectively. They moved out of Hermes core; avoid outdated instructions treating them as still bundled.

## What the ready plugins actually automate

### pi + Honcho

Install: `pi install npm:@honcho-ai/pi-honcho`.

- Session start injects peer card and session summary.
- Before each answer, default `chat` performs reasoned/dialectic retrieval; configurable `context` retrieves relevant conclusions instead.
- Saves human messages and pi replies after every run.
- Explicit `honcho_chat` (1–5 questions in parallel with selectable reasoning) and `honcho_search` (messages + conclusions).
- `/honcho`, login/config/on/off commands, connection/count footer and collapsible injected-memory entries are already supplied. This is usable operator feedback, not a full memory-management UI.
- Default session mapping is **per-directory**, not per Hyperdesk user/chat. `chat-instance` and `git-branch` exist; workspace/peer/config paths are configurable.
- Self-hosting supported via `HONCHO_BASE_URL`/shared endpoint settings; managed Honcho Cloud is optional. Per-turn timeout is 30 seconds, then answer proceeds without memory.

[Official README and source](https://github.com/plastic-labs/pi-honcho).

### pi / dsh / Dcode + Hindsight

Supported installation: `npx @vectorize-io/hindsight-coding-agents install pi` (or `dsh` / `dcode`). **Do not use `pi install npm:@vectorize-io/hindsight-coding-agents`**: the vendor deliberately omits the pi package key; its installer wires the correct bundle.

- Shared core automatically seeds git history, ingests conversation turns and maintains project knowledge pages. Default banks are **per repository**, shared across coding harnesses: `coding-agent::{gitProject}`. Bank/config templates can override this; project defaults are not a customer-user model.
- Current detailed docs specify `autoInject: "reflect"`: low-budget reflection on the **first prompt**, with page-search/recall fallback. Page roster/tool guide refresh defaults to every user turn. Do **not** repeat the older blog's broad claim that a new semantic recall necessarily happens on every prompt; current injection behavior is configurable and more specific.
- Native pi adapter: `session_start` seeds; `before_agent_start` retrieves/injects; `agent_end` writes transcript back; native `hindsight_*` tools.
- Native dsh adapter: `agent/session-start` seeds; `agent/pre-step` retrieves/injects sourced context; awaited `agent/turn-stopping` writes completed exchange. Resolves banks per session workspace; forks retain only newly added turns, not inherited history. Native tools, no MCP. `dsh plugin --profile web add @vectorize-io/hindsight-coding-agents` is also supported.
- Dcode: packaged `SessionStart`/`UserPromptSubmit`/`Stop` Hooks V2 + skill + namespaced MCP tools, installed through Dcode's own plugin manager. Headless read-only tools work; document/initiative write tools require approval unavailable in headless UI.
- Explicit page search/list/read, reflection and ingestion/capture tooling. Seed/status goes to logs for pi/dsh rather than promising an inline UI; these adapters do not provide Hyperdesk's memory-management screens.
- `--server self-hosted --api-url http://localhost:8888` connects existing service; cloud optional. Local daemon mode also exists and requires extraction inference. Automatic package updating defaults on; disable `autoUpdate` to pin.

[Current contract/config](https://hindsight.vectorize.io/sdks/integrations/coding-agents), [pi lifecycle source](https://github.com/vectorize-io/hindsight/blob/main/hindsight-integrations/coding-agents/src/harness/pi-extension.ts), [dsh lifecycle source](https://github.com/vectorize-io/hindsight/blob/main/hindsight-integrations/coding-agents/src/dsh.ts).

### dsh + Honcho

Install existing bundle into the profile actually run: `dsh plugin --profile <name> add @honcho-ai/dsh-honcho`.

Session-start profile/summary/context injection, prompt-scoped `userContext`, configurable periodic dialectic (default every five turns), explicit `honcho_search`, `honcho_chat`, `honcho_remember`. Turns captured in background, debounced, flushed at turn boundaries, before compaction and shutdown; secret redaction included. Later dialectic results may arrive next turn, rather than blocking every answer. `/honcho`, `/honcho config`, `/honcho flush` provide status/config/sync; Web output is in collapsed command panel and links to Honcho dashboard. Configurable `baseUrl` supports self-hosted service. Workspace defaults differ across integrations: share workspace **and** peer explicitly to share memory. [Official integration](https://honcho.dev/docs/v3/guides/integrations/deepseek-harness).

### Hermes + either memory vendor

Install `hermes plugins install hindsight` or `hermes plugins install honcho`, then `hermes memory setup` to select/configure it. Activation is `memory.provider`, not merely enabling a normal plugin.

- Hindsight: automatic conversation capture after turns; recall before turns, optionally reflect instead; explicit retain/recall/reflect tools; hybrid/context-only/tools-only modes. **Default recall is background and injected next turn**; `recall_sync: true` makes retrieval await the current question. Supports bank templates (user/workspace/platform/session), additional read/write banks and self-hosted `api_url` or local embedded mode. Local embedded UI can be launched separately. Current catalog plugin supersedes deprecated pip `hindsight-hermes`.
- Honcho: automatic base context (summary/representation/card), configurable dialectic supplementation, automatic message persistence; explicit profile/search/context/reasoning/conclude tools. Session strategy, workspace, peer identity, context cadence and flush policy configurable; self-hosted `baseUrl` supported. Hermes built-in MEMORY/USER memory remains active alongside external provider.
- Both vendors own the provider source; Hermes catalog supplies reviewed commit pins and update commands, not an adapter the application must author.

[Hermes providers](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/memory-providers.md), [Hindsight Hermes detailed contract](https://hindsight.vectorize.io/sdks/integrations/hermes).

## Deep Agents and Mastra: precise distinction

Hindsight's LangGraph package genuinely exists and supports per-request banks, reusable memory tools and automatic recall/retain graph nodes. Prefer those tools/nodes over claiming a complete substitute persistence store: documented BaseStore deletion is a no-op, keyed reads use ranking and may miss, and namespace enumeration is session-local. This is not complete Deep Agents filesystem/session lifecycle integration. Honcho provides official LangGraph examples, not a dedicated installable Deep Agents plugin. Neither finding means rebuilding the harness itself.

For Mastra, the Hindsight maintainer offered an adapter in issue #18170; Mastra requested an external/community module and closed it pending something reviewable. Closed/completed issue status is **not evidence a package shipped**. Current vendor catalog searches did not verify one for either memory. API/MCP access is possible; automatic retrieve-before/persist-after behavior would need actual application adapter code. [Hindsight LangGraph limits](https://hindsight.vectorize.io/sdks/integrations/langgraph), [Mastra discussion](https://github.com/mastra-ai/mastra/issues/18170).

## Cloud/UI and proof boundaries

All verified pi/dsh/Hermes memory plugins can address a self-hosted memory service; a vendor cloud account is not intrinsically required. **Self-hosting memory does not itself make inference local**: extraction, consolidation and reflective reasoning use configured models/providers. Select those endpoints independently. Hindsight has a separate self-hostable control-plane UI; Honcho plugins link its dashboard, but a self-hosted Honcho dashboard deployment was not verified here. None supplies Hyperdesk's end-user memory screens automatically. [Hindsight deployment/UI](https://hindsight.vectorize.io/developer/installation), [Honcho self-hosting](https://honcho.dev/docs/v3/contributing/self-hosting).

Maintenance evidence is concrete vendor-owned source, current versioned packages, documented lifecycle code and catalog pins. It is not an uptime/support SLA. No plugin compatibility, behavioral quality, Hyperdesk authorization/billing, data-deletion lifecycle or UI was exercised. The practical next choice is **which existing runtime to extend**, not whether to write an agent runtime from scratch.
