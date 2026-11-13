# Hyperdesk — managed inference with Swiss execution

Research date: **2026-11-13**. Public, unauthenticated primary sources only; no account, credentials, inference, purchase or deployment. This is a qualification shortlist, **not a provider/model selection**. Swiss execution is preferred; this does not turn the existing CH/EU permission into a Swiss-only rule. Application/storage/backups on Infomaniak Public Cloud are unaffected.

## Findings that change the decision

- **Sunrise really has a commercial model API**: Sunrise Model as a Service, not merely a chatbot or a guessed Azure resale offer. It publishes an OpenAI-compatible endpoint, model-specific prices, Swiss processing architecture, embedding/reranking/OCR and subscriptions [S1–S6].
- **Infomaniak, Sunrise and Everyware are real managed API candidates**, with materially different catalogs and lifecycle risks. PHOENIQS publishes another Swiss MaaS access route; verify its relationship to Sunrise before treating them as independent failure domains [P1–P4]. Similar documentation is not proof of shared infrastructure.
- **No candidate is publicly qualified against the entire Hyperdesk contract.** In particular, no-silent-substitution is not guaranteed by generic “OpenAI-compatible” support: Infomaniak permits replacements; Sunrise explicitly upgrades minor/patch releases behind stable IDs [I4, S1, S2].
- Public catalogs demonstrate **Kimi + Qwen at Infomaniak**, **GLM + DeepSeek + Qwen at Sunrise/PHOENIQS and Everyware**. Do not promise all four families at one provider or infer deployment availability from a model's open weights.
- **Exoscale on-demand is currently Vienna**, not Switzerland. Its Swiss offering is dedicated managed inference billed for GPU time, a different operating/cost model [X1, X2].

## Qualification shortlist (not ranked)

| Route | Evidence for inclusion | Catalog relevant to preferences | Public commercial position / qualification gap |
|---|---|---|---|
| **Infomaniak AI Services** | Explicit monetisable application integration, Swiss data centers and end-to-end Swiss processing; usage-based OpenAI-compatible API [I1, I5] | Kimi K2.6; Qwen3.5-397B-A17B-FP8 and Qwen3.8-27B-FP8. No GLM/DeepSeek listed in current catalog [I2] | Self-service, no fixed API fee [I4]. Kimi/Qwen entries are beta; pinning, beta withdrawal and metadata retention require qualification. |
| **Sunrise MaaS** | Actual production/development API subscription and customer-application architecture; Swiss compute/storage/operational processing stated [S1, S3–S5] | DeepSeek V3.2 / V4-Flash-0731; GLM-5.2 / GLM-5.3-Flash; Qwen3-8B, Qwen3-VL-235B; no Kimi listed [S2] | CHF 50/month credits minimum, token-metered. Multi-tenant SaaS use/resale rights, signed DPA, version pinning and emergency access need written answers. |
| **Everyware / ELCA MaaS** | Enterprise API, Swiss GPU inference and gateways, explicitly marketed for inference inside ISV products [E1–E3] | Documentation snapshot: `ew/deepseek-v4.1-flash-1017`, `ew/glm-5.3-flash`, `ew/qwen-3.8-flash-next-fp8`; no Kimi documented there [E1] | Controlled onboarding / selected customers. Catalog differs between marketing and technical docs; obtain exact production list and prices, lifecycle/DPA terms. |
| **PHOENIQS / Phoenix Technologies MaaS** | Swiss sovereign model API at `https://maas.phoeniqs.com/`, public catalog and business terms [P1–P4] | DeepSeek V3.2 / V4-Flash-0731; GLM-5.2 / 5.3 Flash; Qwen3 variants; no Kimi listed [P2] | CHF 50/month with 50 credits, rates broadly same as Sunrise [P2, P3]. Explicit resale/sublicensing and competing-service restrictions make written SaaS scope permission important [P4]. Relationship to Sunrise unresolved; not an independently verified extra backend. |
| **Swisscom Swiss AI Platform — managed inference endpoints** | First-party page explicitly exposes managed endpoints through Digital Marketplace, including Apertus; Swiss processing/storage [W1] | Public page confirms Apertus, multimodal, speech-to-text and LLMs but not exact versions or the four preferred families | Plausible enterprise route, not chat-only. Marketplace is client-rendered and yielded no catalog/pricing in static read; exact API, prices, auxiliary models, pinning and DPA remain commercial questions. |
| **Aithene / Vaikoon — business route** | Swiss-owned hardware in a Swiss datacenter; application gateway, zero prompt retention and pinned model versions advertised [A1] | Curated open weights / BYO, but no public exact business catalog found | AI Router directs commercial SaaS/public-facing workloads here. Model/API contract, pricing, sensitive-data agreement, metadata and no-training clauses must be obtained; do not transfer AI Router's personal plan/catalog/terms automatically [A1, A2]. |

**Separate managed-capacity alternatives:** Exoscale Dedicated Inference and VSHN-operated vLLM qualify as managed hosting, not an equivalent shared token catalog. Keep them visible if pinning or isolation excludes shared APIs; do not silently replace the managed-token-API direction with operating dedicated GPU capacity [X1, X2, V1].

## Exact advertised models and public pricing

Prices below are a **dated page snapshot**, not an immutable deployment attestation or quote. CHF per million input/output tokens unless stated. VAT excluded where explicitly stated on provider pages. A model name is not a pinned weights revision; quantization is recorded when the catalog supplies it.

### Infomaniak

From current catalog and price pages [I2, I3]:

| Model | Input / output | Advertised limit / status |
|---|---:|---|
| `moonshotai/Kimi-K2.6` | 0.60 / 3.00 | 256k maximum input; beta; image-text; function calls |
| `Qwen/Qwen3.5-397B-A17B-FP8` | 0.80 / 3.60 | 200k maximum input; beta; image-text; function calls |
| `Qwen/Qwen3.8-27B-FP8` | 0.40 / 3.00 | 100k maximum input; beta; image-text; function calls |
| `mistralai/Mistral-Small-4-119B-2603` | 0.20 / 0.75 | 256k maximum input; image-text; function calls |
| `mistralai/Ministral-3-14B-Instruct-2512` | 0.30 / 0.40 | 100k maximum input |
| `google/gemma-4-31B-it` | 0.20 / 0.40 | 100k maximum input |
| `swiss-ai/Apertus-v1.5-70B` | 0.70 / 2.50 | 100k maximum input; beta |

Auxiliary catalog: Qwen3-Embedding-8B **0.07/M tokens**, BGE Multilingual Gemma2 **0.065/M**, All MiniLM L12 v2 **free**; BGE reranker v2 m3 **0.01/M**, Qwen3-Reranker-0.6B **0.009/M**; Whisper V3 **0.006/minute** [I2, I3]. Reranking uses a **Cohere-compatible** endpoint, not chat/embeddings. No dedicated OCR/document-conversion model is listed; vision is not evidence of an OCR contract. The embedding page contradicts itself on Qwen context (32k prose vs 8,192 input limit); generic FAQ also says image interpretation is still being analysed despite vision models listed. Treat as documentation inconsistencies requiring confirmation, not capabilities proven by execution.

### Sunrise

Catalog maps API IDs to upstream repositories [S2]:

| API ID / actual advertised upstream | Input / output | Context |
|---|---:|---:|
| `inference-deepseek-v32` → DeepSeek-V3.2 | 0.6156 / 1.8469 | 163,840 |
| `inference-deepseek-v4-flash` → DeepSeek-V4-Flash-0731 | 0.1462 / 0.3925 | 1,000,000 |
| `inference-glm5` → GLM-5.2 | 1.077 / 3.386 | 131,072 |
| `inference-glm53-flash` → GLM-5.3-Flash | 0.123 / 0.410 | 1,000,000 |
| `inference-qwen3-8b` → RedHatAI Qwen3-8B w4a16 | 0.0269 / 0.1062 | 40,960 |
| `inference-qwen3-vl-235b` → RedHatAI Qwen3-VL-235B-A22B-Instruct FP8 dynamic | 0.7003 / 2.0000 | 128,000 |
| `inference-qwq-32b` → RedHatAI QwQ-32B w8a8 | 0.9234 / 0.9234 | 32,768 |

Other advertised models: GPT-OSS-120B, Granite 3.3 8B, Mistral-7B-Instruct-v0.3, Apertus-v1.5-70B, RedHatAI Gemma-4-31B FP8, Granite Vision 3.2 2B, Llama 4 Maverick w4a16 and Scout w4a16 [S2].

Auxiliaries [S2, S6]: Qwen3-Embedding-8B **0.0540/M**, BGE-M3 **0.4309/M**, Granite embedding 278M **0.0770/M**; Qwen3-Reranker-8B **0.0080/M**, BGE reranker v2 m3 **0.0077/M**; DeepSeek OCR **0.3848/1.5391**, MinerU2.5-Pro-2605-1.2B **0.38/0.23**; Whisper large v3 and Flix Swiss German **0.006/minute**. Docling file-conversion REST endpoint also documented, with price not established. Blank auxiliary context values in catalog must not become assumed limits. Prefer uploaded/base64 data rather than remote image URLs for sensitive content; example URLs are not data-residency guarantees for external fetches.

Subscription [S4]: **CHF 50/month = 50 credits**, 1 credit = CHF 1 inference capacity; credits expire monthly, no rollover. Top-ups recur unless cancelled. At zero credits requests fail. Paid CHF 1–500 tier: **200 RPM / 1M TPM per subscription**, shared across keys; 501–1,000: 500 RPM / 2M TPM [S7]. No inference was run.

### Everyware / PHOENIQS / enterprise routes

- Everyware technical snapshot offers Qwen3-Embedding-4B, Qwen3-Reranker-4B and GLM-OCR (`ew/glm-ocr`, image-by-image; PDFs require page rendering), in addition to the three LLM IDs above [E1]. Marketing separately lists older DeepSeek V3.2 / GLM 4.5 Air 110B and a broader catalog including DeepSeek OCR, MinerU and Whisper [E2]. **Do not merge those into a verified active catalog.** `/v1/models` is declared authoritative; public page's dynamic price/model list remained “Loading models…”. Numeric prices were not established. Monthly budgets and token billing are advertised [E2, E3].
- PHOENIQS publishes essentially the same upstream catalog/pricing as Sunrise, but GLM Flash uses **`inference-glm5-flash`**, not Sunrise's `inference-glm53-flash`; it additionally lists `inference-glm5-flash-compact` at **0.0625/0.4167**, 512k context [P2]. Subscription CHF 50/50 credits and zero-credit failure documented [P3]. Treat as a separate commercial route, with independence unproven.
- Swisscom/Aithene: exact business catalog and numerical API prices **not established from accessible public primary evidence** [W1, A1].

## Privacy, retention, sensitive processing and version control

| Provider | Public evidence | Remaining contract questions / mismatch |
|---|---|---|
| Infomaniak | Swiss execution [I1, I5]. API terms article 6: no permanent transmitted-content collection except billing/operation; temporary request processing; explicit no training. Operational data includes client ID, count/time/timestamps, size/format/duration/pages [I4, reviewed 2025-10-07]. | No maximum operational-metadata retention established; get log/support/backup locations, DPA/subprocessors and sensitive-data scope. Terms article 5 allow model replacement without prior notice if use unaffected, with email and 30 days explicit-name availability; category migration 90 days. Beta may disappear without notice. **Not a no-silent-substitution guarantee.** |
| Sunrise | FAQ says prompts/responses not stored, shared or logged, no training on both evaluation/base [S5]. Architecture explicitly covers Swiss compute, storage, subcontractor operations; foreign manual/automated access prohibited except controlled emergency situations [S3]. | Architecture still includes audit/security monitoring and operational databases: distinguish payload zero retention from metadata. Need DPA, exact metadata/security retention ≤30 days, location of logs/backups/support and emergency-access exception. Sensitive data are not blanket excluded by the read product docs, but that is not contractual permission. Optional `-GRC` masks identifiers/blocks content: not neutral inference [S5]. Stable major IDs deliberately receive minor/patch upgrades without email; catalog also reserves arbitrary model replacement without notice [S1, S2]. |
| Everyware | Swiss inference, storage and gateways; no training; sensitive corporate/regulated workloads advertised [E2, E3]. Content logging generally disabled; metadata includes timestamps/model/tokens/status. Per-request `x-bf-disable-content-logging: true` suppresses content logging even if global setting changes [E4]. | Metadata retention/deletion/backup/DPA details not established. Response cache is **opt-in**, persistent across restarts with TTL; omit cache key for sensitive workloads and contract default-cache behavior. Generic gateway also supports external providers; restrict to Swiss `ew/` deployments and disallow external fallback [E1, E4, E5]. Full model IDs avoid moving aliases but do not prove immutable weights/no replacements. |
| PHOENIQS | Product claims zero retention/no training [P1]. August 2026 terms: Swiss processing/storage by default, outside CH only by prior written agreement; no training unless agreed; telemetry governed by separate DPA [P4]. | Obtain DPA, limits and independent processing chain. Terms forbid resale/sublicensing outside subscription scope and competing services absent permission; SaaS permission must be explicit. High-risk uses (including recruitment candidate selection/filtering) prohibited: not a blanket sensitive-category ban but material product-use restriction. Broad replacement disclaimer + moving major IDs [P1, P2]. Do not assume its terms are Sunrise's. |
| Swisscom | Swiss processing/storage; data not shared or used for international tech-company development [W1]. | Marketing is insufficient to establish precise no-training clause, payload/metadata retention, DPA, model versions or rights for multi-tenant SaaS. Qualify the **Swiss AI Platform endpoint**, not a generic Azure engagement. |
| Aithene | Swiss datacenter/own hardware, zero request payload logging, pinned versions, no US/Chinese subprocessors advertised [A1]. | Need actual API/version policy, no-training clause, metadata retention, subprocessor list/DPA and SaaS approval. Certifications alone do not answer these. |

**Usage and stop:** Token metering/budgets are advertised, but this research did not prove request-level usage accuracy, streamed final usage, cached/reasoning-token accounting, or that cancelling the HTTP stream actually stops GPU generation/billing. No provider is marked passed for these. Subscription cancellation, a monthly spending limit, `stop` text sequences and a client AbortSignal are four different things. Obtain documented cancellation semantics and later exercise an authenticated, authorised small qualification call (normal, tool call, stream, abort, error, quota exhaustion) with non-sensitive data; no such call was made here. Infomaniak supports spending limits and usage UI [I5]; Sunrise has hard credit exhaustion [S4]; Everyware advertises budgets [E2]. None alone establishes per-user SaaS metering or bounded in-flight overshoot.

## Other discovered routes and why they are not equivalent

- **Exoscale** [X1, X2]: on-demand private-preview token API runs **AT-VIE-2 (Austria)**, no preview SLA. Dedicated managed endpoints list **CH-GVA-2 / CH-DK-2** among available zones, 99.95% SLA on overview, GPU-time + object-storage billing and manual scale-to-zero; autoscaling is still coming soon in detailed FAQ despite broader marketing. Published example hourly GPU rates: A5000 €1.34, RTX Pro 6000 €2.15, 4× RTX Pro 6000 €8.61. Actual Swiss-zone GPU availability, no-training/retention/DPA and model/runtime compatibility require qualification. “Any Hugging Face model” is not proof that every GLM/DeepSeek/Qwen/Kimi version fits or is supported.
- **VSHN / vllm.ch** [V1]: professionally operated Swiss vLLM on cloudscale/Exoscale Swiss zones; quote-based managed capacity (shared/dedicated), not public token catalog. Logs reside in chosen jurisdiction. Default operational access includes VSHN Canada for night work; Swiss-only support option is required for exclusive Swiss access. DPA, logging/retention and pinned model deployment are engagement-specific.
- **AlpineAI / SwissGPT** [L1]: **not merely chat-only**—public integration API exists. However, page describes a licensed application platform, primary model **Mistral Large 3**, automatic model replacement and stored application content, not a public token-priced interchangeable model API. Own hardware in Swiss datacenters claimed; DPA scope explicitly CH **and EEA**, with confidential-data supplemental agreement. Sensitive plaintext allowed and no-training claimed. Exact third-party SaaS API scope/catalog/price/pinning/retention remains unqualified; do not mistake employee seat pricing for backend inference costs.
- **AI Router CHF 39/month** [A2]: real Swiss API on Vaikoon hardware with Qwen3.8 / DeepSeek-V4-Flash, Qwen3 embedding 4B, Whisper turbo, Kokoro. **Commercial SaaS not allowed by default**; explicitly directs production/customer-facing systems to Aithene. Personal plan's fair use (3 parallel, 240 RPM, 10M TPM) is not a commercial offer. No dedicated rerank/OCR evidenced there.
- **CSCS / SwissAI Research** [C1]: research platform explicitly excludes commercial/startup use and personal/confidential/sensitive inputs; metadata retained indefinitely. Do not apply that research-platform exclusion automatically to every separately contracted CSCS/industry service. It is not an immediately usable Hyperdesk commercial backend.
- **Azure/partner/reseller**: Swisscom separately advertises Azure consulting [W2]. That does not prove any given Azure model deployment executes in CH, nor its logging/abuse/DPA boundary. Keep Swisscom Swiss AI Platform distinct; Sunrise MaaS evidence does **not** identify it as Azure resale.

## Commercial answers needed before choosing

1. Written multi-tenant, customer-facing SaaS permission; identify contracting entity, operator, hosting partner and every subprocessor. Establish whether Sunrise/PHOENIQS share capacity/control plane/failure domains.
2. Contractual compute + payload + metadata + support + audit + backups geography (CH preferred, CH/EU permitted), no training, retention/deletion schedule; security/abuse retention ≤30d, zero preferred. Distinguish mandatory billing records from payloads and request metadata; do not claim zero retention from marketing alone.
3. Exact currently available model ID → weights revision/quantization/context/tool/vision capability; no silent substitution, fixed-version option, notice and shutdown/error policy rather than automatic provider/model fallback. Embedding migration needs a reindexing plan if its model changes.
4. DPA and permission for required sensitive categories/professional secrecy; assess use-case restrictions, not a blanket ban on sensitive categories. Confirm remote fetches, file conversion/OCR temporary storage and cache behavior.
5. Metering/abort proof: normal and stream usage, reasoning/cached tokens, interrupted/failing requests, server-side cancellation and billing cutoff; per-key budgets, concurrency, rate/quota semantics and in-flight overrun.
6. Quote normalized for actual workload (LLM, embedding, rerank, OCR): token rates versus monthly expiring credits versus GPU reservation, SLA/capacity and exit/deprecation terms. No model or provider selected by this memo.

## Primary sources

All live URLs accessed **2026-11-13**. No immutable catalog snapshots were available in the consulted sources; those catalog claims are dated observations. Version-bearing model repository links identify advertised artifacts, not immutable deployed revisions. Legal document dates are specified where present.

- I1: https://www.infomaniak.com/en/hosting/ai-services
- I2: https://www.infomaniak.com/en/hosting/ai-services/open-source-models
- I3: https://www.infomaniak.com/en/hosting/ai-services/prices
- I4: https://welcome.infomaniak.com/api/components/cgu/latest?id=87&locale=en_GB — API special terms, review 07/10/2025; mutable `latest` URL.
- I5: https://www.infomaniak.com/en/support/faq/2845/getting-started-guide-ai-services-sovereign-ai-services
- S1: https://documentation.ai.sunrise.ch/maas/
- S2: https://documentation.ai.sunrise.ch/maas/active-models.md
- S3: https://documentation.ai.sunrise.ch/maas/architecture.md
- S4: https://documentation.ai.sunrise.ch/maas/subscriptions/index.md
- S5: https://documentation.ai.sunrise.ch/faq/ai-model-service/
- S6: https://documentation.ai.sunrise.ch/maas/model-service-guides/sample-api-calls.md
- S7: https://documentation.ai.sunrise.ch/maas/rate-limits-and-throughput.md
- E1: https://help.ewcs.ch/AI/
- E2: https://www.everyware.ch/en/sovereign-cloud/sovereign-ai-services/model-as-a-service
- E3: https://www.elca.ch/offering/ai-solutions/sovereign-ai-platform
- E4: https://help.ewcs.ch/AI/request-options/
- E5: https://help.ewcs.ch/AI/api/
- P1: https://documentation.phoeniqs.com/maas/ — canonical https://documentation.kvant.cloud/maas/
- P2: https://documentation.kvant.cloud/maas/active-models/
- P3: https://documentation.kvant.cloud/maas/subscriptions/
- P4: https://www.phoeniqs.swiss/en/terms/terms-of-service — canonical phoeniqs.com; updated August 2026.
- W1: https://www.swisscom.ch/en/business/enterprise/offer/platforms-applications/data-driven-business/swiss-ai-platform.html ; linked marketplace https://digital.swisscom.com/products/swiss-ai-platform/info yielded no static catalog.
- W2: https://www.swisscom.ch/en/business/enterprise/offer/cloud/cloudservices/microsoft-azure.html — surfaced in first-party search, not used as proof of Swiss execution.
- A1: https://aithene.ai/
- A2: https://airouter.ch/
- X1: https://www.exoscale.com/ai-cloud-infrastructure/inference/
- X2: https://www.exoscale.com/ai-cloud-infrastructure/inference/dedicated/
- V1: https://www.vllm.ch/en/ — resolved to https://www.vllm.ch/
- L1: https://alpineai.swiss/en/product/ — modified 2026-09-08.
- C1: https://serving.swissai.svc.cscs.ch/faq — canonical research.computer/faq.
