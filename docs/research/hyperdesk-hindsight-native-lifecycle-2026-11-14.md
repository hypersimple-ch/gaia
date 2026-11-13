# Hindsight native lifecycle: offline mechanism investigation

Research for [Vérifier le cycle de vie natif de Hindsight avant ses compléments](https://github.com/hypersimple-ch/hyperdesk/issues/23), 14 November 2026. Planning only. Qualification remains partial; no architecture decision, engine patch, product implementation, PR or merge. The prerequisite [Réunir les accords et accès de qualification du socle](https://github.com/hypersimple-ch/hyperdesk/issues/22) remains open. Its latest comments establish development actor/extraction routes, while Google Preview remains pending and embeddings/reranking remain unqualified. This assignment authorizes local synthetic probes and source research only; no credentials were read and no inference request was sent.

## Result

Hindsight already has native protections worth exercising before designing complements: raw-fact curation, targeted deletion with observation invalidation, PostgreSQL source locks and consolidation rejection when a source changed after it was read. The local probe exercised those SQL checks and raw deletion on a reduced disposable schema. It did not execute a complete consolidation job or extract anything with AI.

Durable manual authority, semantic suppression across replay/restore, immediate exclusion of every derivative, complete OFF behavior, and the required pin/forgetting policy remain unproved. Existing source provides concrete counterexamples: document reprocess deliberately resets curation; mental-model retraction can be deferred, fail or preserve prose when citations cannot resolve. A native check that a source ID exists does not prove that generated text no longer contains a deleted claim.

## Contract and source pin

The starting point is the [existing comparison at Hyperdesk 6251142c56a206129b3f075693cc8ff0af95372d](https://github.com/hypersimple-ch/hyperdesk/blob/6251142c56a206129b3f075693cc8ff0af95372d/docs/research/hyperdesk-personal-memory-comparison.md). Its native source pin is **vectorize-io/hindsight `f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24`**. This investigation keeps that exact commit. The server's [pyproject](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/pyproject.toml#L5-L11) declares `hindsight-api-slim` version **1.2.0**. The commit message `release(hermes): v1.2.4` concerns another component and is not the API version. Source links below all use this immutable pin.

The confirmed resolution of [Définir le cycle de vie des mémoires utilisateur et entreprise](https://github.com/hypersimple-ch/hyperdesk/issues/7#issuecomment-6618331354) requires manual corrections to override inference, no silent recreation from old content, immediate exclusion from usable context, active purge within 30 days and backup purge within 90 days. Conversations and memories have separate lifecycles. Per-conversation OFF prohibits personal reads and learning while company obligations remain applicable. Pinning protects automatic forgetting, not explicit deletion/departure. Forgetting considers relevance, age and actual reuse, preserving useful temporal context; no numeric threshold is approved. [Choisir le socle technique et les interfaces des modules](https://github.com/hypersimple-ch/hyperdesk/issues/16) requires a dedicated server/instance/database per company, native qualification first, and does not approve generation-based rebuilding.

Evidence labels:

- **Runtime mechanism**: the unmodified native functions actually executed against local PostgreSQL, with exact scope below.
- **Source**: inspected implementation or official documentation; no runtime guarantee inferred.
- **Actual AI**: not exercised in this assignment. Deterministic mechanisms cannot qualify extraction, contradiction resolution, semantic recall or retraction quality.
- **[INFERENCE]**: a consequence or candidate option requiring further qualification.

## Native / extension / gap matrix

| Requirement | Native evidence | Public extension or API | Remaining gap |
|---|---|---|---|
| Correct one fact | Source: `update_memory_unit` edits world/experience, re-embeds, drops derived observations and schedules reconsolidation. Runtime mechanism: changed timestamp detected with correct ID and corrected text in DB. [S1, S3] | Curation API; `validate_memory_update`, bank-write validator. | Full PATCH + graph/observation/mental-model closure unexercised. No permanent manual-authority invariant across future extraction. |
| Delete one memory, preserve another | Runtime mechanism: native PostgreSQL `delete_memory` plus native link cleanup removed the requested row/link and preserved the other row with exact text. Source: outer engine sweeps derived observations before and after deletion. [S2, S4] | Single/bulk memory deletion APIs. | Probe does not exercise the outer engine cascade, archive, sources, derivatives or immediate final-model context exclusion. |
| Observations and co-sources | Source: stale-observation cleanup deletes observations and their history, then clears surviving co-sources' consolidation markers. [S4] | Native targeted deletion and curation initiate this work. | Re-consolidation can cost inference; no AI quality evidence or complete copy inventory. |
| Suspended consolidation after correction | Runtime mechanism: source version check detects correction; native FOR SHARE demonstrably blocks a concurrent mutation. Source: batch drops all prepared actions and stamps on changed source timestamp. [S3] | Native implementation already protects this path. | This is not a complete suspended worker test; other job types and final-send race remain unqualified. |
| Suspended consolidation after deletion | Runtime mechanism: deleted-only source list becomes empty; mixed list retains survivor. Source: create skips only if no source survives. [S3, S5] | Native liveness guard. | With a surviving co-source, semantic contamination is not ruled out by ID liveness. No full mixed-source stale-output insertion exercised. |
| Mental models / summaries | Source: asynchronous retraction refresh, full/delta paths, histories. Manual refresh models excluded from automatic retraction scheduling; no LLM means no scheduled refresh. [S6] | Public refresh/update/delete/preview APIs and validator. | Immediate unusability of old content not guaranteed by eventual refresh. Retraction failure/defer and unresolved provenance can preserve content. |
| Sources / chunks / uploaded originals | Source: fact curation leaves source text intact; document deletion removes document rows/memories and attempts orphan-file cleanup. [S1, S7] | Document deletion/reprocess APIs; `store_document_text` option. | Deleting whole document can remove unrelated facts. Keeping history while suppressing only a claim needs source eligibility rules. Physical file/WAL/backup purge unqualified. |
| Reprocess / old-source replay | Source: reprocess uses original text, `update_mode=replace`, `force_reextract=True`; official docs warn it resets curation. [S1, S8] | Bank-write/import validation; deny unsafe operations or validate controlled inputs. | No demonstrated semantic tombstone against new ID/paraphrase/old assistant answer. No replay runtime test. |
| Isolated restore | Source: native mental-model delta code handles wholly unresolved citations by dropping citations and retaining content. [S6] | Import validation exists; extension docs distinguish import from in-instance clone. [S9] | No backup restore performed. Newer correction/deletion state must be enforced before reopening; missing state cannot justify service. |
| Per-conversation OFF / global OFF | Source: separate read/write/refresh/consolidate validators and pipeline knobs, not a complete personal-memory OFF contract. [S9] | Operation validator + controlled caller; load extension in API and all workers. | No OFF runtime proof, no accepted-write fence demonstrated for arbitrary job finishing without another API/provider call. Company obligations must remain separate. |
| Pin / adaptive forgetting | Source: `pinned` mental-model subtype is distinct from protecting raw memories from automatic forgetting. Curation/archive and consolidation are available. [S1, S10] | External policy may call public curation/deletion APIs. | No demonstrated native policy combining relevance, age and actual reuse with protected pins/manual corrections. No thresholds invented. |
| Immediate exclusion / physical purge | Source: invalidation archives raw facts; targeted delete is stronger but does not remove every original/summary/trace. [S1, S2, S6, S7] | Controlled reads, writes and model-send boundary; explicit deletion APIs. | DB row deletion is not disk/WAL/provider/cache/log/backup erasure. Active <=30d/backups <=90d require deployment/operational proof absent here. |
| Auxiliary attribution / route compatibility | Source: LLM routing, model-call observation, bank tagging and configurable provider transports. [S9, S11] | `LLMRequestExtension`, `ModelCallExtension`, OpenAI-compatible embedding/Cohere-compatible rerank endpoints. | No actual AI/embedding/rerank attempt, initiator ledger, per-attempt credit gate or approved provider compatibility exercised. |

## What the native concurrency code actually does

In the consolidation apply transaction, `lock_consolidation_write_set` locks documents then memories. `_sources_changed_since_read` compares each source's read-time `updated_at` against the current row while holding FOR SHARE locks. A changed timestamp empties prepared deletes, updates, creates and consolidation stamps; the next fetch can read current facts. This is concrete native stale-correction handling, more precise than assuming every delayed native result writes unconditionally. The probe exercised the lower SQL check and its lock, while the enclosing batch rejection is source evidence. [S3]

Deletion follows a different route. `delete_memory_unit` sweeps dependent observations, deletes the fact, then sweeps again. The storage sweep removes the affected observations and observation history, and requeues remaining sources. Native observation creation filters source IDs under a liveness lock and skips when **all** sources disappeared. [S2, S4, S5]

A mixed-source scenario still needs a full job experiment: J reads A containing SAPHIR-742 and B containing an unrelated project, prepares text containing both, A is deleted, then J completes. The runtime filter returns B. `_apply_create_observation` retains the supplied `observation_text` and creates using surviving IDs when that list is nonempty. **[INFERENCE]** This path permits a stale semantic claim to survive with changed provenance unless another enclosing check rejects the action. The source-version comparator ignores missing rows; deletion is handled by per-action liveness, not by classifying absence as an edit. This report establishes the filter result and source path, not an end-to-end exploit or an AI output. [S3, S5]

The guards concern native SQL consolidation, not every retain/reflect/refresh/import/restore execution. A model response already sent before mutation cannot be recalled by deleting rows. Exact final transmission must be checked at the actual send boundary, after filtering/truncation, under the separate lifecycle contract.

## Derived content, originals and replay

Curation preserves the document as historical source. The docs' phrase that editing regenerates derived knowledge is qualified by asynchronous work, and by mental models' independent lifecycle. Invalidation moves a fact into `invalidated_memory_units`, retaining audit data and allowing revert; it must not be presented as physical deletion. Reprocessing explicitly re-extracts original text and resets curation. A document hash or source ID is not durable human authority. [S1, S8]

For mental models, `_submit_refreshes_for_retracted_grounding` is best effort after commit. It only schedules auto-refreshing models; it skips with provider `none` and may defer behind pending consolidation. Delta refresh can pay for `mental_model_retraction_ops`; failures explicitly leave claims in the document for retry. If all citations are unresolvable, code treats this as copied/restored provenance breakage and leaves prose untouched while dropping citations. Histories retain prior text. A successful raw-fact delete therefore cannot by itself acknowledge immediate exclusion of every summary/version/source. [S6]

Document deletion includes optional trace deletion when `HINDSIGHT_API_LLM_TRACE_DELETE_WITH_DOCUMENT` is on, keyed to recorded document/memory metadata; orphan-file cleanup happens after SQL commit. This is useful native coverage, not proof that every retained trace mentioning the same text is found or every physical copy is gone. Keeping the original conversation while suppressing a memory also prevents treating whole-document deletion as an automatic answer. [S7]

Restore needs an isolated environment with API/worker/model-send disabled until newer corrections/suppressions are recovered and applied. **[INFERENCE]** Serving a pre-deletion snapshot without newer lifecycle state can resurrect content; the source's unresolved-citation handling supplies no business-level suppression registry. Neither snapshot restore nor import/clone was exercised here. [S6, S9]

## OFF, pinning and auxiliary routes

Disabling auto-consolidation only prevents that maintenance path; recall, retain and other surfaces remain distinct. The public validator can deny operations, resolve read/write tag scopes and validate memory updates, import and mental-model refresh. It must run in both API and workers; background request contexts have no original HTTP headers. Completion hooks occur after work. The inspected public surface does not establish a universal transactional user-policy check before every generated-object commit. **[INFERENCE]** A controlled caller and extension can enforce ingress/read admission, while outstanding work still requires path-by-path qualification. Per-conversation OFF must never enqueue that turn for later personal catch-up; company obligations are not switched off with personal memory. [S9]

A mental model called `pinned` is a stored synthesis, not the required pin protecting a user memory against automatic forgetting. Manual corrections also require protection against future contradictory inference. Native curation supplies useful primitives, but neither consolidation nor trace retention demonstrates the approved relevance/age/actual-reuse forgetting policy. No TTL or score threshold is proposed. [S1, S10]

`LLMRequestExtension.resolve` has schema/bank/operation/provider/model context, can deny or route LLM calls, and reuses its decision for retries. It does not route embeddings/reranking. `None` permits defaults; fail-closed behavior must be deliberate. Batch retain is incompatible with this extension. `ModelCallExtension` observes completed LLM/embedding/rerank/decision calls, including usage and operation attribution, but errors are swallowed and it is not a spending gate or durable billing ledger. Operation/bank trace attribution alone does not identify an initiating user in a shared company bank. [S9]

`HINDSIGHT_API_LLM_SEND_BANK_AS_USER` and `HINDSIGHT_API_RERANKER_SEND_BANK_AS_HEADER` provide attribution seams on supported routes. Remote embedding and reranking transports have endpoint/retry configuration; model/provider selection is server infrastructure, not an arbitrary per-bank selection contract. An opaque bank/header is not authentication, and bank identity is not automatically initiating user/work item. Qualification must observe API and worker requests, all auxiliary calls, SDK retries/fallbacks and attribution without relying on one successful actor/extraction tuple in [Réunir les accords et accès de qualification du socle](https://github.com/hypersimple-ch/hyperdesk/issues/22). No provider endpoint was called here. [S11]

## Reproducible local mechanism probe

Assets: [`probe.py`](probes/hindsight-native-lifecycle/probe.py) and [`observed.jsonl`](probes/hindsight-native-lifecycle/observed.jsonl). The script verifies checkout HEAD, selects the named unmodified native functions via Python AST and executes their bodies unchanged. AST selection avoids importing/initializing the whole engine and provider dependency tree. File hashes are printed. A tiny delegate only forwards `lock_live_memory_ids` to the real native SQL function; it does not fabricate results. Native `delete_unit_links` is bound as the dialect method. SQL fixtures create just `memory_units` and `memory_links` with columns needed by these functions.

This reduced schema omits native migrations, vector/FTS indexes, document/archive/history tables, actual storage-extension initialization, HTTP authentication and worker execution. Native fact deletion is exercised directly, without claiming outer-engine derivative cleanup. The driver's version below is the probe dependency, not a qualified installation of the server's package requirements (which require asyncpg >=0.32.0). No generated observation or AI answer is faked.

Observed environment: Python 3.12.13 from uv; asyncpg 0.31.0; official PostgreSQL image `postgres@sha256:846a7ddaa67a4b354ae1d21087b683901aa6113a4ed626d3787cfbf6c85e3e07`, local image ID `sha256:140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4`. Own container `hyperdesk-hindsight-native-20261114`, host port `127.0.0.1:55483`, data tmpfs, trust authentication only in this disposable local environment. The pre-existing authentication container was not used or modified. The probe ran once after preparation, exited 0, dropped its schema, and its own container was removed. No build/lint/test/formatter was run.

Reproduction (choose an unused local port/container name if needed; Docker and read-only network for source/image/package downloads required):

```sh
git clone --filter=blob:none --no-checkout https://github.com/vectorize-io/hindsight.git /tmp/hindsight-native-source
git -C /tmp/hindsight-native-source checkout f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24
uv venv /tmp/hindsight-probe-venv
uv pip install --python /tmp/hindsight-probe-venv/bin/python asyncpg==0.31.0
docker run --detach --name hindsight-lifecycle-disposable \
  --tmpfs /var/lib/postgresql/data:rw --publish 127.0.0.1:55483:5432 \
  --env POSTGRES_HOST_AUTH_METHOD=trust \
  postgres@sha256:846a7ddaa67a4b354ae1d21087b683901aa6113a4ed626d3787cfbf6c85e3e07
# Wait for this container's pg_isready before running the probe.
SOURCE_DIR=/tmp/hindsight-native-source \
DATABASE_URL=postgresql://postgres@127.0.0.1:55483/postgres \
  /tmp/hindsight-probe-venv/bin/python docs/research/probes/hindsight-native-lifecycle/probe.py
docker rm -f hindsight-lifecycle-disposable
```

Actual exercise command:

```sh
SOURCE_DIR=/tmp/hindsight-native-src-20261114 \
DATABASE_URL=postgresql://postgres@127.0.0.1:55483/postgres \
  /tmp/hindsight-native-probe-venv-20261114/bin/python \
  docs/research/probes/hindsight-native-lifecycle/probe.py
```

Concrete assertions and observed results:

1. A suspended reader's old timestamp detects exactly memory `...0001` after a committed manual correction; DB contains `Preference: formal (manual correction)`.
2. While native FOR SHARE holds, PostgreSQL reports the other connection's `wait_event_type=Lock`; after commit its mutation returns `UPDATE 1`.
3. Native targeted raw deletion returns `...0001`; `...0002` retains exactly `Keep: project Boreal deadline December.` and zero links remain.
4. Late native liveness filter returns `[]` for deleted-only input and `[...0002]` for mixed sources.

The trace ends `result=PASS` with its explicit mechanism boundary. No full replay, isolated backup restore, OFF transition, summary refresh or actual AI extraction result is asserted.

## Minimal options for the architecture owner

These are candidates, not approved architecture:

1. Keep native raw correction/deletion and concurrency mechanisms. Qualify the mixed-source race and complete correction/delete API paths before adding replacements. Do not introduce engine patches or generation rebuild to make this report appear complete.
2. Use public validators and a controlled façade to reject unauthorized/off-mode reads, writes and unsafe reprocess/import/clone paths. Qualify every outstanding-job commit path separately; a provider gateway alone cannot reject a late local write.
3. Keep minimal, protected correction/suppression/source-eligibility state outside inference output if native replay cannot preserve authority. Determine its precise scope and retention with the owner; no indefinite plaintext secret tombstones or universal paraphrase detector is assumed.
4. Fence affected derived reads and actual final sends immediately while selective native deletion/repair completes. Prove scope preserves unrelated memories and company obligations; do not label a UI hide as semantic deletion. Blanket permanent disabling would not satisfy the memory objective.
5. Keep pin/forgetting policy explicit and independent of mental-model naming. Use native public mutation primitives where they satisfy the contract; calibrate on actual usefulness and temporal history before selecting thresholds.
6. Keep restores closed until newer lifecycle state is reapplied. Prove actual active/backup cleanup schedules in the deployment; this disposable DB exercise cannot certify the 30/90-day obligations.

## Outstanding qualification and blockers

- Full native pinned API/worker environment and its migration/index/storage configuration were not installed. Reduced-schema native SQL mechanisms are the completed runtime scope; no technical impossibility of a complete environment is claimed.
- Actual AI extraction/consolidation/reflection/mental-model retraction, French/usefulness/provenance quality, mixed-source stale text, old/new-ID/paraphrase replay, and actual restore remain unexercised. A broader authorized native qualification needs approved usable tuples for every route and a disposable full environment. Existing actor/extraction results in [Réunir les accords et accès de qualification du socle](https://github.com/hypersimple-ch/hyperdesk/issues/22) do not prove these scenarios.
- Embeddings/reranking compatibility, authenticated initiating-user/work-item attribution and per-attempt budget/OFF/cancellation behavior remain unqualified. No access to credentials or inference calls was authorized for this offline assignment.
- No end-to-end OFF or pin/forgetting runtime proof. No active-store inventory, WAL/object/log/cache/provider-copy lifecycle or backup expiry/restore proof.
- Google prerequisite remains open; no dependency is removed. No tracker comment, closure or architecture decision is made by this report.

## Immutable primary sources

- **S1** [Official memory curation, archive and reprocess warning](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/memories.mdx#L101-L223); [native update/validation contract](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L12701-L12875).
- **S2** [Native single-memory deletion orchestration](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L11748-L11909); [raw SQL deletion](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memories/pg/engine_curation.py#L47-L53); [link cleanup](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/db/ops_postgresql.py#L270-L314).
- **S3** [SQL liveness and revision checks](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memories/pg/consolidation.py#L50-L137); [consolidator source checks](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/consolidation/consolidator.py#L698-L743); [batch rejection transaction](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/consolidation/consolidator.py#L3080-L3131).
- **S4** [Observation deletion, history cleanup and surviving source requeue](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memories/pg/writes.py#L243-L344).
- **S5** [Native observation creation and surviving-source behavior](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/consolidation/consolidator.py#L4062-L4128).
- **S6** [Retraction scheduling](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L21217-L21298); [delta retraction, unresolved provenance and failed/deferred unsay](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L18461-L18763); [mental model history](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L19739-L19810).
- **S7** [Document deletion, optional traces and postcommit files](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L11386-L11559).
- **S8** [Reprocess original text with forced replacement extraction](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L14175-L14268).
- **S9** [Official extension contracts, retries/background/import/clone caveats](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/extensions.md); [validator interface](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/extensions/operation_validator.py#L685-L1290); [LLM request routing interface](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/extensions/llm_request.py); [model-call observability](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/extensions/model_call.py).
- **S10** [Pinned mental-model insertion](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L17740-L17770); [mental-model public API](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/mental-models.mdx).
- **S11** [LLM/bank attribution configuration](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/configuration.mdx#L278-L308); [embedding endpoints/retries](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/configuration.mdx#L872-L937); [rerank transports/header](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/configuration.mdx#L980-L1003); [server infrastructure versus bank configurable fields](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/config.py#L4099-L4233).
