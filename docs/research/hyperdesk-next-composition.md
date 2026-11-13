# Hyperdesk: Next.js + Controller composition

Research date: 2026-11-13. **Static primary-source research only: no integration, stream, cancellation, restart, authorization, or visual behavior was executed/tested.** No repository changes.

## Recommendation

**[DESIGN RECOMMENDATION] Keep Next.js for the web application and one long-lived Node/Hono application service per company behind the same public origin.** Route `/api/*` to that service, everything else to Next.js. The service owns Better Auth, business endpoints/tools, the registered Mastra AgentController and its Sessions. This is one business backend, not a Next backend plus a second AI backend. The provider console has its own auth/database boundary; do not accidentally share customer sessions with it.

Browser composition: Next.js + HeroUI → assistant-ui's **ExternalStoreRuntime** → a small application-owned projection/command adapter → `@mastra/client-js` → official Controller routes. Mastra owns the only agent loop and durable conversation history in the company's PostgreSQL. The browser store is a disposable projection, not another history database. Do not add Assistant Cloud, a separate history service, a `LocalRuntime` agent loop, or parallel AI SDK chat endpoint for the same conversation.

**Why this rather than embedding by default:** Controller Sessions, event buses, running work, grants and pending approvals are process-local; stored threads/settings can survive process recreation, but active runs and arbitrary Session state do not automatically survive it. Separating their owner from frontend deployment/reload lifecycle is the boring operational choice. This reasoning is an inference from the documented lifetime model, not a benchmark or tested reliability claim. [Controller docs](https://mastra.ai/docs/harness/agent-controller)

## Both hosting options are actually supported

| Option | Primary evidence | Consequence |
|---|---|---|
| Separate long-lived Node/Hono | Official `@mastra/hono` `MastraServer({ app, mastra })`; `await server.init()` installs routes/middleware. | Directly hosts existing Controller endpoints; supports one explicit runtime owner. Two processes to operate, but no duplicate business backend is necessary. |
| Embedded Next.js App Router | Official **`@mastra/next`**, installed with `hono`, exports `createNextRouteHandler({ mastra, prefix })` for a catch-all route. It builds the same Hono `MastraServer`, initializes once lazily and reuses it **within the same process**. | Valid no-fork alternative for a deliberately single long-lived Node Next process; not evidence of shared Sessions across replicas/serverless invocations. UI deployment also restarts the Controller owner. |

Sources: [Hono adapter](https://mastra.ai/reference/server/hono-adapter), [Next adapter](https://mastra.ai/reference/server/next-adapter), [Next adapter source](https://github.com/mastra-ai/mastra/blob/main/server-adapters/next/src/index.ts), [MastraServer route registration](https://mastra.ai/reference/server/mastra-server). The actual Next adapter uses Hono internally; manually wrapping Hono inside Next is unnecessary. Do not mistake Mastra's [Next chat tutorial](https://mastra.ai/integrations/frameworks/next-js), which calls `handleChatStream` on an Agent, for a Controller integration.

**[INFERENCE]** A shared PostgreSQL database alone does not make the live Controller Session/event bus cross-process. For either option, start with one runtime owner per company; multi-replica ownership/routing and restart recovery require a separate proven design, not a generic load balancer assumption. Next supports self-hosted streaming, but proxies must pass it without buffering. [Next self-hosting](https://nextjs.org/docs/app/guides/self-hosting)

## UI adapter: supported extension point, not an existing Controller connector

assistant-ui explicitly says there is **no `@assistant-ui/react-mastra` package**. Its official Mastra guide is an Agent/AI SDK stream integration, **not AgentController**. Therefore do not claim this chosen trio is turnkey. [Official Mastra integration](https://www.assistant-ui.com/docs/integrations/frameworks/mastra/overview)

Its supported [`useExternalStoreRuntime`](https://www.assistant-ui.com/docs/runtimes/custom/external-store) is the no-fork seam: supply projected messages, `isRunning`, conversion, `onNew`, `onCancel`, and appropriate thread/tool callbacks. **[DESIGN RECOMMENDATION]** Map sending to Controller `sendMessage`, cancellation to `abort`, approvals/suspensions to their Controller methods, and thread operations/history to Controller APIs. Reconstruct Controller message deltas by message ID; do not append every delta as a new message. Editing/regeneration/branching should remain disabled unless their semantics are deliberately implemented against Controller history; exposing callbacks enables those UI capabilities.

This is custom integration code using official extension APIs, not a fork or a replacement agent runtime. Exact message/tool/reasoning conversion and stale-state handling remain unproven until a bounded integration exercise.

## Streaming, cancel and reconnect contract

The [Controller client API](https://mastra.ai/reference/client-js/agent-controller) documents:

- `await session.create()` creates/resumes by Session ID. A controller's registration **key**, not necessarily its internal ID, addresses the client.
- `await session.subscribe({ onEvent, reconnect: true, onReconnect, ... })` establishes **SSE**. Establish the subscription before sending. `sendMessage()` returns separately; assistant output arrives as `message_start/update/end` events.
- `subscription.unsubscribe()` stops/releases that subscription. **Run cancellation is the distinct `session.abort()` operation**; `steer()` aborts then sends a new turn. Do not implement Stop as merely closing SSE, or assume navigating away should cancel the task.
- Established streams reconnect with exponential backoff; initial subscription failure rejects and needs explicit handling. Heartbeats are documented every 25 seconds, idle timeout defaults to 60 seconds.
- **Missed events are not replayed.** On reconnect fetch `state()` and `listMessages()` for the message gap. This is resynchronization, not exact stream continuation. HTTP client lacks the server-side `session.displayState.get()` surface. Whether all in-progress tool/approval UI can be fully reconstructed after a gap needs verification; do not promise lossless reconnect.
- Restart durability is a separate problem from reconnect: storage preserves history/settings, not automatically the active live run/pending approval.

**[DESIGN REQUIREMENT]** Proxy configuration must preserve cookies, streaming, heartbeat traffic, and correct external origin; disable stream buffering and choose compatible idle timeouts. Exact ingress behavior has not been checked.

## Better Auth placement

Both [Hono](https://better-auth.com/docs/integrations/hono) (`auth.handler(c.req.raw)`) and [Next](https://better-auth.com/docs/integrations/next) (`toNextJsHandler(auth)`) are official integrations. Pick the handler placement corresponding to the runtime owner, **not both for the same installation**. For the recommendation, Hono owns `/api/auth/*`; Next uses the React client and, where needed, forwards request cookies for server-side session reads. If embedding instead, use the official Next auth handler and the same server-side auth instance as Mastra.

Mastra already has official **`@mastra/auth-better-auth` / `MastraAuthBetterAuth({ auth })`**, configured via `server.auth`; cookie sessions plus `MastraClient({ credentials: 'include' })` are documented. No custom auth-provider fork is needed. [Mastra Better Auth integration](https://mastra.ai/integrations/auth/better-auth)

Authentication is not proof of tenant/thread authorization: derive and validate principal/resource/Session/thread access server-side, including reconnect, cancellation, approvals and history operations; do not trust client-supplied IDs. Custom route prefixes require explicitly matching auth public/protected patterns—Mastra warns defaults can fail under changed prefixes. [Auth overview](https://mastra.ai/docs/auth/overview)

## HeroUI v3 facts

The selected [HeroUI React docs](https://heroui.com/en/docs/react/getting-started/quick-start) are **v3**, requiring React 19+ and Tailwind CSS v4. Install `@heroui/react` and `@heroui/styles`; global CSS imports `tailwindcss` **before** `@heroui/styles`. **No HeroUIProvider is required in v3.** Do not copy v2 provider/plugin/framer-motion setup.

At research time, [published npm metadata](https://registry.npmjs.org/@heroui/react/latest) reports **`@heroui/react@3.2.7`**, depending on `@heroui/styles@3.2.7`; peers also include React DOM 19+, React Aria/React Aria Components, SSR/utils and internationalized-date packages. Resolve/install their compatible declared peers and pin versions at implementation time rather than assuming the two-package quickstart is the complete peer inventory. Package/source [license is Apache-2.0](https://github.com/heroui-inc/heroui/blob/v3/LICENSE), not MIT. This finding covers the open-source library, not any separately sold HeroUI product.

**[DESIGN RECOMMENDATION]** HeroUI supplies the application shell/forms; assistant-ui supplies chat behavior/primitives with application styling. HeroUI does not replace assistant-ui's runtime, and the default assistant-ui example UI is not evidence of a ready-made HeroUI theme. Specific primitive composition, focus/keyboard behavior and global-style coexistence need a UI integration check.

## Decisions/proof still needed

1. Approve separate runtime ownership versus a single embedded long-lived Next process; neither choice warrants serverless/multi-replica Controller durability claims.
2. Fix company Session/thread ownership policy, simultaneous-tab semantics, and server-side authorization enforcement; auth adapter presence alone is insufficient.
3. Define the reconnect/restart UX, especially missed pending approvals, incomplete live messages and interrupted work; no exactly-once send/replay claim is supported here.
4. Prove the narrow external-store adapter against text, tools, approvals, Stop, reconnect + hydration, thread switching, and cross-user denial before calling the composition validated.
