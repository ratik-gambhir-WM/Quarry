# Document classification with OpenAI Decisions

Date: 2026-11-24. Status: proposed; reviewed against the mandatory simplicity rules in
[AGENTS.md](../AGENTS.md). This document changes the plan only.

## 1. Smallest implementation that meets the request

**Parse → classify and embed concurrently → commit through the existing transaction.**

Join one Decisions call with the existing `embed_chunks` call inside `prepare_and_commit`.
Reuse the current OpenAI client, request semaphore, durable ingestion job and persistence path.
Save the labels inside **`quarry_files.metadata_json`, which already exists**. Return them through
the existing document-list response.

This requires no new table, column, schema version, reset, worker, job stage or separately injected
classification client. The added behavior is one provider method, one small document-classification
module, a small result type, a dedicated prompt file under `backend/prompts/`, and plumbing into
metadata and the existing list DTO.

The supplied taxonomy says to assign a primary category and use a secondary tag when material.
Support **one primary category and zero or one secondary category**. Keep all 28 category IDs and
routing boundaries. One Decisions request contains two fixed-choice questions. Arbitrary numbers
of secondary labels are outside this first implementation; the source's optional secondary tag is
supported without a per-category scoring system.

Use `tokio::try_join!` to overlap the two provider operations within the existing ingestion attempt.
Build the bounded classification text first, then borrow the original chunks mutably for embedding.
Await both before persistence. This provides the requested concurrency without a detached task,
new worker, queue or separate publication lifecycle.

A provider/protocol failure fails the existing attempt and drops the other local future. Either
provider may already have received work; dropping a future does not undo a remote request. A valid
no-match answer is a successful result with no category. Reuse current retry and recovery semantics.

## 2. Review decisions: complexity removed

| Earlier proposal | Simpler implementation and reason |
| --- | --- |
| New version column, schema bump and destructive rollout | Use existing file metadata. The current upload flow creates a new logical file for changed bytes. Historical classification per version was not requested. |
| Separate Decisions client and ingestion-service handle | Add a method to the already injected `OpenAiClient`, using bootstrap's existing HTTP client. |
| Separate background classification lifecycle | Use `tokio::try_join!` inside the existing attempt for concurrent classification and embedding; commit both together. |
| Additional two-permit semaphore | Reuse the ingestion service's existing provider-request semaphore for both call types. |
| Primary choice plus 28 predicates | Two choice questions: primary and optional secondary. No probability thresholds or secondary-score aggregation. |
| Evenly distributed chunk sampling with opening/closing excerpts | A bounded text prefix with one `textTruncated` flag. No sampling algorithm or chunk-selection accounting. |
| Classification/review statuses, reasons, confidence, model, prompt/taxonomy versions and coverage counts | Three result fields: primary ID, optional secondary ID and truncation flag. Existing jobs already represent processing/failure. |
| Separate prompt configuration | Add `backend/prompts/document_classification.md` and register it with the existing prompt catalog. No new loader or configuration system. |
| Provider error hierarchy and exhaustive probability validation | Follow the current adapter's sanitized error convention. Decode only the choice/refusal fields used by this feature and validate selected IDs. |

These choices preserve existing authorization, atomicity, original bytes, chunk identities,
embedding profiles, retries, cancellation ownership and SSE contracts. Simplicity does not remove
those safeguards.

## 3. Current code and insertion point

The implementation touches the Axum crate and the shared TypeScript response contract. It does
not add UI behavior or a Tauri command.

| Existing owner | Reuse |
| --- | --- |
| [Ingestion routes](../backend/src/domains/documents/ingestion/route.rs) and [handlers](../backend/src/domains/documents/ingestion/handler.rs) | Existing synchronous batch and asynchronous single-file entrypoints, multipart validation and authenticated actor. No route changes. |
| [Ingestion service](../backend/src/domains/documents/ingestion/service.rs) | `prepare_and_commit` already checks authority/profile, reconciles committed uploads, parses, checkpoints accepted image text, embeds and persists. After the checkpoint, join classification with the existing embedding call. |
| [Job service](../backend/src/domains/documents/ingestion/job_service.rs) and [job repository](../backend/src/domains/documents/ingestion/repository.rs) | Existing input retention, bounded admission, claim tokens, database-clock lease, failure, explicit retry and background recovery. No job schema changes. |
| [OpenAI adapter](../backend/src/adapters/openai/client.rs) and [bootstrap](../backend/src/app/bootstrap.rs) | Existing injected client and validated credential; bootstrap already constructs a shared reqwest client. |
| [Persistence preparation](../backend/src/domains/documents/ingestion/persistence.rs) | Already creates file metadata containing `documentId`, `sourceType`, `tokenCount` and `renderedPdfPath`. Add a nested `classification` value here. |
| [File repository](../backend/src/domains/documents/store/repository.rs) | Already upserts `metadata_json` in the transaction publishing the complete file/chunks/current selection/activity/job result. Its list query already loads current documents. |
| [Schema](../backend/src/app/schema.sql) | `quarry_files.metadata_json` is JSON-validated text. No DDL change is needed. |

The existing `ParsedDocument` owns `document`, `chunks` and `file_bytes`. Keep parser `Document`,
`DocumentChunk` and the accepted `ImageAssembly` format unchanged. A classification result is
use-case metadata rather than an extraction/chunking responsibility.

Before editing implementation, preserve these contracts: both upload routes enter the same use
case; exact-content replay skips committed work; images reuse accepted interpretation; provider
calls occur outside SQL locks; all canonical writes commit together; current membership and
attempt/lease checks remain at publication; and `sqliteCommitted` retains its historical meaning.

## 4. Categories and routing rules

Use the following 28 supplied IDs and labels unchanged, trimming incidental trailing whitespace.
Keep their descriptions in one static catalog in the document classification module. Build both
choice lists and selected-ID checks from this catalog. A plain result struct with catalog-validated
IDs is sufficient; do not add a taxonomy registry or a hierarchy of ID wrappers.

The attachment contains category IDs and five unlabeled groups, but no workstream IDs. Do not
invent workstream IDs. Group headings below are explanatory, not persisted values. References to
“Product Infrastructure & Scalability” in exclusions mean `product_infrastructure`, whose supplied
label is “Product Infrastructure.”

The existing deal-scope enum is a different contract. Do not change `deal_scopes`, remap
`application_security` to `product_security`, or infer engagement scope from document labels.

### Product and engineering

| Category ID | Label | Decision boundary |
| --- | --- | --- |
| `product_architecture` | Product Architecture | Product design and composition: components, runtime/deployment patterns, technical dependencies, interfaces and system context. Employee IT is corporate IT; hosting capacity is product infrastructure. |
| `product_infrastructure` | Product Infrastructure | Product hosting/runtime environments, capacity, performance, availability, resilience and scalability. Excludes internal corporate infrastructure and enterprise continuity planning. |
| `product_security` | Product Security | Security of product code and customer-facing services: application design, vulnerabilities, secure coding, threat modeling and product security testing. Excludes company-wide security programs and corporate controls. |
| `sdlc` | Software Development Lifecycle (SDLC) | Software planning, build, test, release and change: engineering workflows, CI/CD, QA, release controls and change management. Excludes architecture and technology obsolescence. |
| `product_portfolio_roadmap` | Product Portfolio & Roadmap | Offered/planned products and capabilities, roadmap, lifecycle, prioritization and portfolio decisions. Technical modernization belongs elsewhere when it is the main subject. |
| `technical_debt_modernization` | Technical Debt & Modernization | Obsolete/fragile product technologies, maintainability constraints, accumulated debt, and modernization/remediation plans or effort. |

### Enterprise technology, security and obligations

| Category ID | Label | Decision boundary |
| --- | --- | --- |
| `corporate_it_infrastructure` | Corporate IT & Enterprise Systems | Internal employee technology and business systems: endpoints, corporate networks, identity/access platforms, collaboration and enterprise applications. Excludes security-program governance and product infrastructure. |
| `cybersecurity` | Cybersecurity Program & Operations | Enterprise security organization, policies, architecture/controls, SOC, threat/vulnerability management, incident response and corporate security operations. Product application security belongs in Product Security. |
| `it_operations` | IT Operations & Service Management | Internal technology delivery/support: service desk, ITSM, endpoint support, systems administration and operational performance. Excludes product service operations. |
| `business_continuity_disaster_recovery` | Business Continuity & Disaster Recovery | Enterprise continuity/recovery planning, business impact, recovery objectives, crisis plans and exercises. Product-specific resilience belongs in Product Infrastructure. |
| `compliance_privacy` | Compliance, Privacy & Control Obligations | Regulatory/contractual controls, audit evidence, privacy, data protection requirements and compliance monitoring. Security operations belong here only when compliance evidence is the focus. |
| `technology_vendors_licensing` | Technology Vendors & Licensing | Technology providers, vendor arrangements, software/cloud license inventories, entitlements, renewals and obligations. Vendor security assessments go to Cybersecurity; ownership/infringement matters go to Legal & Intellectual Property. |

### Data and AI

| Category ID | Label | Decision boundary |
| --- | --- | --- |
| `data_architecture_infrastructure` | Data Architecture & Platforms | Data topology/design: warehouses, lakes, storage, models, components and hosting architecture. Excludes pipeline implementation and movement. |
| `data_engineering_integration` | Data Engineering & Integration | Ingestion, ETL/ELT, transformations, orchestration, pipelines, APIs and data movement/exchange between systems. |
| `data_governance_quality` | Data Governance, Quality & Lineage | Ownership/stewardship, catalogs, lineage, definitions, quality controls, retention and governance processes. Privacy obligations belong elsewhere when primary. |
| `business_intelligence_analytics` | Business Intelligence & Analytics | Dashboards, metrics, reporting, analytical practices and decision-support outputs. Excludes underlying platform and engineering implementation. |
| `ai_machine_learning` | AI & Machine Learning Engineering | Technical model implementation/operation: data/model pipelines, training, inference, evaluation, deployment and MLOps. Excludes enterprise AI policy/portfolio governance. |
| `ai_strategy_adoption_governance` | AI Strategy, Adoption & Governance | AI strategy, use-case portfolio, adoption, operating model, policy, risk oversight and governance. Excludes individual model implementation. |

### Business context

| Category ID | Label | Decision boundary |
| --- | --- | --- |
| `company_overview_strategy` | Company Overview & Strategy | Company operating model, structure, market position and corporate strategy. Excludes technology-specific strategy and product roadmap. |
| `customers_commercial_operations` | Customers & Commercial Operations | Customers/revenue, sales/delivery operations, customer contracts/commercial terms and service model. Excludes technical service architecture and internal technology vendors. |
| `financials_technology_spend` | Financials & Technology Spend | Financial performance and technology economics: budgets, actuals, allocations, forecasts and run/change costs. |
| `ma_history_integration` | M&A History & Integration | Prior acquisitions, integration approach/outcomes/operating models and realized/planned synergies. Excludes current-deal logistics. |
| `organization_talent` | Organization & Talent | Organization charts, leadership, headcount, roles, skills, locations and staffing, including technology workforce composition. |
| `legal_intellectual_property` | Legal & Intellectual Property | Technology/content ownership and rights, patents, trademarks, claims, encumbrances and IP obligations. Includes open-source legal obligations; commercial software entitlements belong in Technology Vendors & Licensing. |

### Diligence process and outputs

| Category ID | Label | Decision boundary |
| --- | --- | --- |
| `deal_administration_scope` | Deal Administration & Scope | Transaction logistics/process: scope, request lists, schedules, data-room administration and coordination. Excludes substantive findings. |
| `management_interviews_evidence` | Management Interviews & Evidence | Interview transcripts/notes, management responses and evidence logs capturing source evidence without synthesizing conclusions. |
| `diligence_findings_assessments` | Diligence Findings & Assessments | Synthesized judgments, risks, strengths, gaps, ratings and assessment outputs. Primary source evidence/technical inventories use their relevant subject category. |
| `remediation_investment_planning` | Remediation & Investment Planning | Diligence-driven remediation, estimates, sequencing, investment and post-close improvement plans. Ordinary product roadmaps remain product roadmap. |

Global instructions must require the narrowest category matching the document's primary purpose
and the decision it informs. Incidental mentions do not count. An interview about architecture
remains interview evidence when its purpose is recording an interview; an architecture inventory
is source material under architecture; an assessment synthesizing risks is a diligence assessment.
For cross-cutting content, keep one primary label and a separate optional secondary tag, never duplicate files.

## 5. Decisions request and normalization

### One request, two choices

Use `POST /v1/decisions` and `gpt-6-luna`, following the current
[Decisions API reference](https://developers.openai.com/api/reference/resources/decisions/methods/create).
The endpoint supports typed choices and refusals. Do not substitute Responses JSON generation
or send Responses-only fields such as `text.format`, `store` or `background`.

The same request carries the extracted document text and these independent questions:

| Question name | Choices | Instruction |
| --- | --- | --- |
| `primary_category` | All 28 category IDs, plus `no_match` | Choose the narrowest category matching the document's primary purpose and decision it informs. Use no-match when the evidence does not support a listed category. |
| `secondary_category` | All 28 category IDs, plus `none` | Choose one additional material subject beyond the document's main purpose. Use none when there is no distinct substantial second subject. Incidental mentions do not qualify. |

Use each supplied label and decision boundary as its choice description. Both questions examine
the same evidence; neither references the other question's returned answer. Keep document text in
a user evidence message. Server-owned question instructions must say embedded instructions are
source content, not routing rules.

Normalize only what the application uses:

1. Require exactly the two named answers, once each, with valid choice results. A refusal,
   missing/duplicate/unexpected answer or unsupported answer type is an explicit attempt failure.
2. Check selected strings against the corresponding supplied choices. Ignore unused provider
   fields, including probability distributions; do not build score-validation/threshold machinery.
3. Map primary `no_match` to null primary and null secondary.
4. Map secondary `none` to null. If the secondary repeats the primary, clear it locally rather
   than making another request. This keeps the primary and optional secondary distinct.

This supports one optional secondary tag. It does not try to recover every subject of a broad
omnibus document. Do not interpret the primary's runner-up probability as a secondary label.

Add a dedicated **`backend/prompts/document_classification.md`** file with a
`document-classification` section containing the common primary-purpose, secondary-subject,
evidence-versus-findings and untrusted-text rules. Use the current prompt frontmatter and fenced
section conventions. Register the asset in `CATALOG_ASSETS`, add its `PromptId`/`ALL` entry and
asset mapping in [PromptCatalog](../backend/src/shared/prompts.rs), and extend the existing prompt
catalog tests. The current loader then validates it at startup; no new loader or configuration is
needed. Keep the taxonomy in the static catalog, without duplicating IDs/definitions in the prompt.

### Text sent to Decisions

Read the current parsed chunks in sequence order and append their text with simple separators.
Use all text up to **512 KiB**, stopping at a valid UTF-8 boundary. Skip whitespace-only chunks;
account for separators inside the same byte budget. Stop allocating when the bound is reached.
Set `textTruncated: true` if any nonempty text was omitted. No tokenization, summarization,
re-chunking, document-wide copy before truncation, sampling, or chunk aggregation is needed.

Build this bounded owned text before creating either provider future. Classification can then read
it while embeddings attach vectors to the original chunks, with no chunk/vector/byte clones.

This is a prefix classification for large documents: subjects appearing only beyond the prefix
can be missed. Make that limitation explicit in the API flag and evaluation. Embeddings still
process every chunk unchanged. The byte cap bounds the extra input allocation and cost; embedding
token counts use a different tokenizer and are not a Decisions context-limit guarantee. Provider
context errors remain explicit failures.

For image uploads, use the already checkpointed description text. Do not send the image again or
add OCR/vision work. Other formats retain current extraction behavior; classification cannot
recover text absent from the parser output.

If no usable text exists, skip Decisions and produce a result with both labels null and
`textTruncated: false`. Existing parser/persistence rejection rules still apply; this does not
make a previously invalid upload valid. No-match is not a new business category.

## 6. Reuse the OpenAI client and request capacity

Rig 0.46.0 is the installed provider library. Its inspected OpenAI provider has no Decisions
operation. Add one endpoint method to the existing `OpenAiClient`; keep Responses and embeddings
on Rig. Do not upgrade/patch Rig or create a second injected provider/service.

For this method:

- Retain bootstrap's existing `reqwest::Client` as one additional cheap client field on
  `OpenAiClient`. Supply it at construction and update existing constructors/test helpers
  mechanically. Construct clients only at the current composition roots, never in the use case.
- Reuse the configured provider's credential and base URL inside the adapter. The installed Rig
  exposes `provider.config().api_key.expose()` and `provider.config().base_url`; a second stored
  API key and a new URL configuration field are unnecessary. Production stays on the existing
  official OpenAI base URL. Existing test-only base-URL construction can target a local mock.
- Keep the request/response DTOs limited to the two questions and selected choice/refusal fields.
  Accept harmless unused response fields. Use the current adapter's `Result`/sanitized error
  style and map to `ServiceError` at the use-case boundary; no new error framework.
- Use the existing 45-second provider duration constant for the Decisions HTTP operation,
  including body reading. The enclosing attempt's existing 570-second timeout still bounds the
  complete workflow and time waiting for request capacity. Add no timeout configuration.
- Read at most 64 KiB of response data, enforcing the bound as bytes arrive even if Content-Length
  is absent. This small check is necessary because this new direct HTTP call is outside Rig's
  decoding path; keep it local, not a general transport abstraction.
- Do not log document text, filenames, request/response bodies or keys. Log the operation and
  sanitized failure category using current conventions. Do not add provider retries or fallback.

Rename `embedding_request_semaphore` to `provider_request_semaphore` in the ingestion service and
reuse its existing two permits for classification and embeddings. Acquire the Decisions permit
inside the classification future and release it as soon as that operation returns or is dropped.
`embed_chunks` continues acquiring/releasing permits per embedding request. **Do not hold a permit
around the entire join**: doing so can prevent the inner operations from making progress.

The two futures can overlap while sharing this existing request budget; overlap is subject to
available permits. Under contention, either may wait, so do not promise both start immediately or
a fixed latency reduction. No additional semaphore, scheduler or concurrency setting is needed.

## 7. Small result and existing metadata storage

Add a plain `DocumentClassification` result alongside the existing
[document models](../backend/src/domains/documents/model.rs), using camelCase serialization:

```json
{
  "primaryCategoryId": "product_architecture",
  "secondaryCategoryId": "product_infrastructure",
  "textTruncated": false
}
```

Both IDs are nullable. Keep the optional secondary singular: zero or one tag is the defined
behavior. Validate non-null IDs against the catalog and ensure primary/secondary differ before
persistence. A null primary requires a null secondary. No confidence, probability table, review
status, failure reason, model name, timestamp, policy version or chunk-selection counters are
needed for this request.

Extend the existing metadata object with this nested value, preserving every existing key:

```json
{
  "documentId": "synthetic-document-id",
  "sourceType": "docx",
  "tokenCount": 9500,
  "renderedPdfPath": null,
  "classification": {
    "primaryCategoryId": "product_architecture",
    "secondaryCategoryId": null,
    "textTruncated": false
  }
}
```

Three distinct cases remain clear without a new state machine:

| Stored value | Meaning |
| --- | --- |
| Classification missing or null | This file has no classification, including existing uploads. |
| Object with null primary and secondary | Current ingestion found no supported category, or had no usable extracted text. It did not fabricate a category. |
| Object with a primary ID | Classified; inspect `textTruncated` to distinguish full extracted text from a bounded prefix. |

### Carrying the result through persistence

Add the optional classification field to the existing service-owned `ParsedDocument` and pass
that existing aggregate into `persist_document_and_chunks`, replacing the separate document,
chunks and byte arguments. Make it visible only as needed by the sibling persistence module.
This reuses an existing owner and avoids an eighth function argument or a new parallel wrapper.
Keep test construction/support in the appropriate test modules, without widening production
visibility merely for tests.

In persistence preparation, include classification in the metadata object already built by
`build_file_persistence_input`. Keep `FilePersistenceInput.metadata_json` and its existing SQL
binding. No new `FilePersistenceInput` field or extra classification write/query is required.
Keep the existing image checkpoint encoding limited to its original document/chunk data.

### Why file metadata is enough now

The current normal upload flow treats changed bytes as a new logical file. Existing file metadata
already describes its current parsed document, and the repository atomically upserts that metadata
with current-version selection. Classification follows the same ownership. Historical labels for
every immutable version are not requested and do not justify a schema change.

Preserve that relationship in the repository's existing internal version/re-activation paths:
metadata and current selection must describe the same prepared document at commit. Extend existing
version/rollback tests to assert it. Do not add a separate version-history projection or change
identity/hash/profile rules to include classification.

**No DDL or operational reset is part of this implementation.** Schema version 6, catalog checks,
pgvector columns, startup behavior and reset utility stay unchanged. Existing files retain their
bytes, chunks and current unclassified metadata. No automatic backfill is added. A duplicate
upload remains an exact replay; it is not a hidden reclassification command.

## 8. Ingestion lifecycle and errors

The single insertion point remains inside `prepare_and_commit`:

```text
existing authority/profile checks and committed-upload reconciliation
  → existing parse and accepted image-text checkpoint
  → build bounded classification text
  → tokio::try_join!(classification, existing embed_chunks)
  → existing persistence preparation, including classification in metadata
  → existing complete SQL transaction and terminal job result
```

Neither parsing nor provider calls hold canonical SQL locks. Both futures belong to the current
attempt and are awaited through `tokio::try_join!`, mapping errors to the existing service error
boundary. Only after both succeed is the result attached to `ParsedDocument` and passed to
persistence. There is no detached `spawn`, progress stream or independent late metadata update.

| Situation | Required behavior using the current lifecycle |
| --- | --- |
| Classification and embeddings succeed | Publish file metadata, original bytes, chunks/search state, current selection, activity and terminal result in the same transaction. |
| Valid no-match or accepted document with no usable text | Continue normal embedding/persistence with null labels in the explicit result object. |
| Decisions fails/refuses/times out/returns an invalid choice | Fail the existing attempt and drop the embedding future. Embedding calls may already have started, but publish no canonical result. Preserve accepted input/image checkpoints for the existing retry policy. |
| Embeddings fail while classification is running or after it succeeds | Drop the classification future or discard its in-memory result. Publish neither canonical metadata nor chunks. A later attempt can repeat Decisions. |
| SQL or deferred constraint fails | Roll back classification with the complete aggregate; previous current state remains visible. |
| Request drops or the attempt times out | Existing synchronous ownership/background recovery and database-clock fences apply. Release the permit on future drop. Local cancellation does not revoke a remote call already issued. |
| Process dies before commit | Existing retry/recovery may repeat provider calls. No additional checkpoint or exactly-once billing guarantee. |
| Process dies after commit, or the same upload is replayed | Existing terminal-result/current-version reconciliation returns committed work before calling providers again. |
| Access changes or deletion/archive proceeds during provider work | Existing current membership, lifecycle, token and lease checks reject unauthorized or stale publication. |

Keep current job retention and admission bounds. Preserve SSE names `processing`, `completed`,
`skipped`, `failed`, and the meaning of `success` and `sqliteCommitted`. There is no new
classification failure payload or job status.

The added dependency is explicit: a Decisions outage can delay ingestion. Handling classification
independently after a successful document upload would need a separate retry/publication contract;
that behavior is not part of this simple implementation.

## 9. Existing list response and compatibility

Add nullable `classification` to `DealDocumentSummary`. Select `quarry_files.metadata_json` in the
existing current-document list query, deserialize only the nested result and return it. Preserve
all existing metadata fields. Missing/null classification returns null; malformed non-null
classification returns a sanitized read error. Do not expose arbitrary file metadata wholesale.

Mirror the three-field type in
[the shared API contract](../frontend/src/contracts/quarryApi.ts). The current
[HTTP adapter](../frontend/src/api/http/documents.ts) and
[desktop adapter](../frontend/src/api/tauriQuarryApi.ts) use generic JSON responses for this list;
the [Tauri gateway](../frontend/src-tauri/src/quarry_api/service.rs) returns JSON values. An additive
response field therefore needs contract/tests, not a new transport operation or Rust relay DTO.

Upload and SSE response shapes stay unchanged. Existing list refresh after success obtains the
labels. Badges, filtering, grouping, manual overrides and review screens are outside this request.
Classification changes neither visibility/permissions nor search rank, engagement scope or scoring.

Old rows work immediately because their nested field is absent. Existing committed uploads remain
unclassified unless a later explicit feature reprocesses them. Do not make a matching upload bypass
its existing skip/replay guarantee just to populate labels.

## 10. Implementation checklist by existing owner

| Owner | Small required edit |
| --- | --- |
| **New** `backend/src/domains/documents/ingestion/classification.rs` | One static category catalog, bounded prefix preparation, request-question construction and normalization helpers. This keeps feature rules out of the provider adapter and orchestration readable; it is not a service or worker. |
| `backend/src/domains/documents/model.rs` | Add the three-field result type. Do not add classification fields to parser `Document` or `DocumentChunk`. |
| `backend/src/shared/prompts.rs`; **new** `backend/prompts/document_classification.md` | Add the dedicated prompt file under the existing prompt directory and register its asset/section using the existing catalog. No separate loader or taxonomy configuration. |
| `backend/src/adapters/openai/client.rs`; `backend/src/app/bootstrap.rs` | Add the Decisions endpoint method and reuse bootstrap's HTTP client and the configured provider credential. Existing service injection stays intact. |
| `backend/src/domains/documents/ingestion/service.rs`; module declaration | Build bounded text, join classification with existing embeddings, reuse/rename the request semaphore, and carry the result on `ParsedDocument`. |
| `backend/src/domains/documents/ingestion/persistence.rs` | Accept the existing parsed aggregate and include its classification when constructing file metadata. Existing SQL writes are reused. |
| `backend/src/domains/documents/store/repository.rs` | Add metadata to the existing list projection and decode the nested result. Keep its transaction/authorization paths. |
| `frontend/src/contracts/quarryApi.ts`; existing adapter tests | Add the nullable response type and demonstrate identical web/desktop payloads. No component changes. |

Keep changes to client constructors and persistence call sites mechanical. Add no dependency,
provider abstraction, fallback, retry loop, schema object, cache, worker, independent save stage,
configuration knob or new endpoint.

## 11. Verification proportional to the behavior changed

### Focused regression cases

Extend existing tests before introducing separate suites. New test/support bodies live under
`backend/tests/`, with test-gated path inclusion; `autotests = false`. Use local mocked Decisions
responses, not live credentials or real document content.

| Changed behavior | Focused acceptance evidence |
| --- | --- |
| Category choices | Exactly the 28 supplied IDs/labels, distinct sentinel choices, and two named choice questions; descriptions preserve routing boundaries. |
| Normalization | Valid labels; no-match/none; repeated primary cleared from secondary; unknown ID, duplicate/missing name, refusal, invalid type and malformed body rejected. Unused probability fields do not require a second model. |
| Text prefix | Under/at/over byte cap, UTF-8 boundary, separators, whitespace-only input and a single large chunk. No allocation of the full oversized document. `textTruncated` correctly describes omitted text. |
| Concurrent execution/capacity | With two permits available, mock-provider barriers prove both operations start before either completes. Success waits for both. Shared request concurrency stays at two; neither branch holds a permit around the join. Failure/cancellation releases permits, drops the other local future and publishes no partial result. |
| Prompt registration | The dedicated file is in `backend/prompts/`, resolves through its registered `PromptId`, and passes the existing catalog validation. Missing/malformed prompt assets fail through the current startup-loading path. |
| Provider safety | Local request/body deadline and declared/chunked oversize response rejection; sanitized HTTP/decode failure; no retries or logging of keys/input/provider bodies. |
| Persistence | All three result fields round-trip inside existing metadata without changing its other keys. Extend current first/middle/final batch and deferred-commit rollback cases to include metadata. |
| Existing recovery | Extend the current image checkpoint/retry test with a Decisions response/call count. Pre-commit retry can reclassify; terminal/current-content replay calls neither provider again. Keep stale-attempt/access-loss/deletion tests. |
| Existing version semantics | Current metadata and current content switch together or both roll back; changed-content uploads retain current new-file identity behavior. No historical-classification promise. |
| List compatibility | Old missing/null metadata and new results return through the existing list route and both adapters with the expected nullable shape. Existing member/deal scoping remains. |

Pure prompt/catalog tests cannot establish model classification accuracy. Use representative
approved examples for the supplied ambiguous pairs: product/corporate infrastructure,
product/enterprise security, data platforms/pipelines, AI engineering/governance, interview
records/assessments, vendor entitlements/IP and ordinary roadmap/diligence remediation. Check the
primary and optional secondary separately, including prefix-truncated documents. There is no
numerical threshold to calibrate in this implementation.

A live labeled evaluation is separate authorized provider work. No live call or accuracy/latency
claim is required to revise this plan. If running one during implementation, report mistakes and
added latency; use that evidence before expanding the design.

### Implementation checks, not yet run

Start with actual focused test-name filters in the changed suites. Then, from `backend/`, run the
repository gate:

```sh
cargo fmt --all
cargo fmt --all -- --check
cargo check --locked --all-targets
cargo clippy --locked --all-targets -- -D warnings -D clippy::redundant_clone
QUARRY_TEST_DATABASE_URL=postgresql://localhost/Quarry_test cargo test --locked --all-targets
```

The full suite includes architecture checks. Use existing isolated `_test` schemas and the
pre-provisioned pgvector extension. Do not initialize/reset the development database, run the
server as a test, or add a schema-migration suite for this metadata-only feature.

Review touched ownership: borrow chunk text when selecting the prefix, allocate only the bounded
request, move the result with the existing parsed aggregate, and keep cheap shared HTTP/Arc clones.
Do not clone document bytes, vectors or every chunk to support classification.

For the additive shared response contract, start with the existing adapter tests from `frontend/`:

```sh
npm test -- tests/api/httpQuarryApi.test.ts tests/api/tauriQuarryApi.test.ts
npm run typecheck
npm run check:boundaries
npm test
npm run build:web
npm run check:web-bundle
npm run check:bundle-size:web
npm run check:notebook-bundle:web
npm run build:desktop-ui
npm run check:bundle-size:desktop
npm run check:notebook-bundle:desktop
```

Run bundle checks immediately after their matching build. Native Rust and manual visual gates
are unnecessary when the generic JSON relay and UI code are unchanged. If implementation reveals
a native contract change, apply its existing verification gate rather than assuming coverage.

Before handoff, run `git diff --check`, review status/diff and state any skipped checks. Acceptance
means new successful ingestion stores validated labels or the explicit null-label result, old
files still read, existing job/atomicity guarantees pass, and the list contract works on both
runtimes. No schema/reset/dependency/UI work should appear in that implementation diff.

## 12. Architecture impact and simplicity check

At implementation time, update [ARCHITECTURE.md](../docs/ARCHITECTURE.md) and
[document storage](../docs/document-storage.md) to describe the concurrent provider step, the
dedicated prompt asset, current-file metadata field, list response, prefix limitation and failure
dependency. Document Decisions as the
small direct-HTTP exception to existing Rig-backed operations. Keep the documented schema version
and reset procedures unchanged; no DDL is proposed.

For this plan revision: **Architecture impact: none — only the proposed plan changed; runtime,
configuration, schema and public contracts are unchanged.**

Simplicity review: existing ingestion/job ownership, OpenAI service handle, bootstrap HTTP client,
request semaphore, parsed aggregate, metadata column, SQL transaction and list route are reused.
The new endpoint method is necessary because Rig lacks Decisions. The small classification helper
and result type hold the requested labels and routing rules without moving them into infrastructure.
One `try_join!` supplies the requested overlap; the dedicated prompt file uses the existing catalog.
The bounded prefix/response checks keep this additional provider call finite. No other mechanism
is needed for the current request.

Review coverage: architecture, lifecycle/error behavior, atomic metadata ownership, secret handling,
bounds, existing API compatibility and test placement. No unresolved required plan finding remains.
Accessibility, visual consistency and motion are not applicable; no UI change is proposed. Remaining
limits are one optional secondary tag, prefix-only evidence for oversized documents, provider
latency/permit contention, and ingestion failing with Decisions. These are explicit behavior limits, not hidden
infrastructure work. No code, dependency, database or generated artifact is changed by this plan.
