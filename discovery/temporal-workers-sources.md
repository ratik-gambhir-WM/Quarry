# Temporal worker research: evidence and sources

Research date: November 19, 2026, America/Chicago. This register accompanies the [assessment](temporal-workers-research.md) and [validation plan](temporal-workers-validation-plan.md).

The research used the local working tree and public primary sources from Temporal's documentation, official repositories, and published Rust package documentation. No credentials, real `.env` files, local database contents, or user documents were read. No Temporal account, Service, Worker, schema, dependency, or provider request was created.

## 1. Repository evidence

Paths below are evidence locations, not a claim that every line or every related module was exhaustively audited. Named symbols help relocate evidence as the active working tree evolves.

| Evidence | Observation used in the assessment |
| --- | --- |
| [Root guide](../AGENTS.md) | Runtime boundaries, current schema policy, writer controls, frontend/native contracts, verification and architecture-impact requirements |
| [Backend manifest](../backend/Cargo.toml), [lockfile](../backend/Cargo.lock) | Rust/Axum/Tokio/SQLx baseline and lack of an existing Temporal dependency |
| [Bootstrap](../backend/src/app/bootstrap.rs), [server entry](../backend/src/main.rs) | Infrastructure construction, document supervisor ownership, template lifecycle, shutdown assembly |
| [PostgreSQL client](../backend/src/adapters/postgres/client.rs) | `with_writer_lease`, retained session ownership, generation fence, guarded mutation transaction and independent read paths |
| [Worker lifecycle helper](../backend/src/shared/worker.rs) | `WorkerHandle`, `StopSignal`, five-second `DRAIN_GRACE`, owned task drain/abort, detached-on-drop behavior |
| [On-demand task helper](../backend/src/shared/on_demand_task.rs) | Coordinator admission, rescan notification, retirement race handling, local task lifecycle |
| [Document supervisor](../backend/src/domains/documents/ingestion/job_service.rs) | `start_worker`, `DocumentSupervisor`, 1–8 clamped concurrency, 200 ms polling, minute maintenance, SQL-backed event snapshots |
| [Document ingestion](../backend/src/domains/documents/ingestion/service.rs) | `process_claim` / `prepare_and_commit`, 570 s deadline, parsing, image checkpoint, concurrent embedding/classification, shared semaphores |
| [Document queue repository](../backend/src/domains/documents/ingestion/repository.rs) | Admission, immutable inputs, background promotion, claim tokens/leases, final fences, pruning and replay |
| [Document preparation/publication](../backend/src/domains/documents/ingestion/persistence.rs) | `CommitContext`, complete prepared chunk set, content identity, retained attempt/classification publication |
| [Canonical document repository](../backend/src/domains/documents/store/repository.rs) | Complete publication entry point and domain persistence ownership |
| [Classification service](../backend/src/domains/documents/classification/service.rs) | Bounded provider retries/timeouts, sampling handoff, optional ingestion result, synchronous reclassification |
| [Classification implementation](../backend/src/domains/documents/classification/) | Current in-progress flow, failed/disabled enrichment behavior, generation CAS, provider/sample bounds, known gaps |
| [Notebook worker](../backend/src/domains/notebooks/save_jobs.rs) | Four weak-reference worker loops, 120 s deadline, blocking export/chunk, embedding and final publication |
| [Notebook pipeline](../backend/src/domains/notebooks/pipeline.rs) | Pinned fingerprint, model/dimensions, embedding batches of 16, vector validation |
| [Notebook job repository](../backend/src/domains/notebooks/job_repository.rs) | Explicit retries, attempts, lease/token, slot and immutable job state |
| [Notebook service](../backend/src/domains/notebooks/service.rs) | Service construction starts notebook workers; separate bounded search behavior |
| [Notebook API/recovery](../ARCHITECTURE.md#77-personal-notebooks-and-durable-saves) | Accepted snapshot versus saved revision, atomic native/search publication, operation replay, retention and SSE |
| [Template facade](../backend/src/domains/templates/slide_templates/facade.rs) | `for_user`, shared Worker, configured stage attempts/timeouts, startup recovery and stop path |
| [Template worker](../backend/src/domains/templates/slide_templates/processing/worker.rs) | Alternating stage coordinator, claim token/lease calculation, timeout/cancel, three-attempt policy and jitter |
| [Template processing service](../backend/src/domains/templates/slide_templates/processing/service.rs) | Stage service boundary around provider work and fenced completion |
| [Deletion worker](../backend/src/domains/deals/deletion/worker.rs) | Pages, bounded `JoinSet`, request-triggered recovery scans and idle retirement |
| [Deletion service](../backend/src/domains/deals/deletion/service.rs) | Acceptance task survives HTTP future cancellation; local drain, purge, verification and completion sequence |
| [Deletion repository](../backend/src/domains/deals/deletion/repository.rs) | Scoped canonical cleanup and durable receipt ownership |
| [Deletion contract](../ARCHITECTURE.md#78-permanent-deal-deletion) | Preserved/out-of-scope resources, lifecycle reservation, statuses/phases, recovery boundaries |
| [Document storage](../ARCHITECTURE.md#93-atomic-document-publication-and-durable-recovery) | Capacity, input/checkpoint retention, synchronous versus background work, identity/readiness/publication guarantees |
| [PostgreSQL storage](../ARCHITECTURE.md#91-shared-postgresql-schema-version-7) | Pool/writer controls, schema initialization/reset boundaries, separate test database, recovery procedures |
| [Maintained architecture](../ARCHITECTURE.md) | Relevant sections 7.3–7.8, 8.1–8.5, 9.1–9.4, configuration and external-integration maturity |

### 1.1 Existing test evidence inspected as coverage locations

The following suites were located to identify regression responsibilities. They were **not executed** for this documentation-only task, and this list is not a statement that their current contents prove a future Temporal integration.

- [Document supervisor tests](../backend/tests/unit/domains/documents/ingestion/job_service_tests.rs)
- [Document queue tests](../backend/tests/unit/domains/documents/ingestion/repository_tests.rs)
- [Document persistence integration tests](../backend/tests/integration/domains/documents/ingestion/persistence_tests.rs)
- [Notebook save worker tests](../backend/tests/unit/domains/notebooks/save_jobs_tests.rs)
- [Template worker tests](../backend/tests/unit/domains/templates/slide_templates/processing/worker_tests.rs)
- [Architecture tests](../backend/tests/integration/architecture_tests.rs)
- [Shared lifecycle tests](../backend/tests/unit/shared/worker_tests.rs)

### 1.2 Baseline and documentation drift

The repository was dirty before research began, including backend document classification, related schema/auth/contracts/tests/docs, and frontend/Tauri adapter changes. The report preserves that work and labels the baseline as a working-tree snapshot. It does not equate “observed in source” with “merged” or “running in production.”

Some guidance and retained documents still mention schema 5, older graph projections, or template app membership. Current root instructions/live schema describe schema 7 and PostgreSQL/pgvector ownership; current template facade uses authenticated-user scoping. Older design files under `plans/` and the pre-existing PostgreSQL discovery plan were consulted only as historical context, not as current contracts. The report does not implement or endorse their obsolete operations.

The research deliberately did not rewrite existing architecture/docs to tidy that drift, because the requested scope is Temporal discovery and those files already contain user edits. Before implementation, re-read the relevant source and resolve any drift directly affecting the chosen integration.

## 2. Primary external source register

All sources below were accessed during this research on November 19, 2026. Documentation is mutable; pin release-specific references in an implementation. Source titles/descriptions identify the specific fact checked, not a general endorsement of marketing claims.

### 2.1 Product and Rust maturity

| ID | Source | Evidence and caveat |
| --- | --- | --- |
| T01 | [Temporal homepage](https://temporal.io/) | User-provided entry point; technical conclusions use the narrower documentation below |
| T02 | [Rust SDK GA announcement](https://temporal.io/changelog/rust-sdk-generally-available) | Dated September 4, 2026; corrects outdated Rust pre-release assumptions |
| T03 | [Published Rust SDK listing](https://docs.rs/crate/temporalio-sdk/latest) | Resolved to 1.2.0 at research time; release listing identifies November 9, 2026; `latest` can change |
| T04 | [Native Rust API reference](https://docs.rs/temporalio-sdk/1.2.0/temporalio_sdk/) | Core authoring surface and explicitly gated experimental APIs |
| T05 | [Official Rust SDK repository](https://github.com/temporalio/sdk-rust) | Native SDK versus Core distinction, crate layout, build requirements, license |
| T06 | [Official Rust SDK README](https://raw.githubusercontent.com/temporalio/sdk-rust/main/crates/sdk/README.md) | Native programming model, test support, feature gates and replay constraints; `main` can move |
| T07 | [Rust quickstart](https://docs.temporal.io/develop/rust/quickstart) | Setup, example crate set, local ports and default in-memory development Service; examples show 1.0.0 |
| T08 | [Rust Worker process guide](https://docs.temporal.io/develop/rust/workers/worker-process) | Macro direct dependencies, runtime/registration, instance Activity injection, versioned Worker example |
| T09 | [Rust Workflow basics](https://docs.temporal.io/develop/rust/workflows/basics) | Struct/method authoring and replay requirements; code examples must be compiled against selected release |
| T10 | [Rust Activity basics](https://docs.temporal.io/develop/rust/activities/basics) | Activity authoring boundary and context |
| T11 | [Rust Standalone Activities](https://docs.temporal.io/develop/rust/activities/standalone-activities) | Direct Client-started Activity, prerequisites and lifecycle APIs |
| T12 | [September 2026 release digest](https://temporal.io/blog/durable-digest-september-2026) | Rust SDK and Standalone Activity GA context; feature-specific prerequisites still apply |

### 2.2 Execution semantics and operational correctness

| ID | Source | Evidence and caveat |
| --- | --- | --- |
| T13 | [Understanding Temporal](https://docs.temporal.io/evaluate/understanding-temporal) | Service/Worker/Workflow/Activity responsibilities and normal execution location |
| T14 | [Activity definition](https://docs.temporal.io/activity-definition) | Effectful Activity model, repeat execution/idempotency considerations |
| T15 | [Rust message passing](https://docs.temporal.io/develop/rust/workflows/message-passing) | Signals, Queries, and Updates; these are not cross-store transactions |
| T16 | [Child Workflows](https://docs.temporal.io/child-workflows) | Independent child lifecycle and composition |
| T17 | [Rust Continue-As-New](https://docs.temporal.io/develop/rust/workflows/continue-as-new) | Bounded history for long-lived orchestration |
| T18 | [Workflow ID and Run ID](https://docs.temporal.io/workflow-execution/workflowid-runid) | Identity/reuse distinction; product deduplication remains a separate policy |
| T19 | [Retry policies](https://docs.temporal.io/encyclopedia/retry-policies) | Different defaults for Activities versus Workflow Executions; unlimited default Activity attempt policy |
| T20 | [Rust Activity timeouts](https://docs.temporal.io/develop/rust/activities/timeouts) | Start/Schedule-To-Close, queue wait, heartbeat, retry and next-delay concepts |
| T21 | [Rust cancellation/reset](https://docs.temporal.io/develop/rust/workflows/cancellation) | Cooperative cancellation, abrupt Workflow termination, reset implications |
| T22 | [Task Queues](https://docs.temporal.io/task-queue) | Task routing/polling and capability registration responsibilities |
| T23 | [Worker performance](https://docs.temporal.io/develop/worker-performance) | Capacity/cache/poller tuning and measurement; no Quarry performance numbers inferred |
| T24 | [Schedules](https://docs.temporal.io/schedule) | Recurrence, overlap, catch-up, pause, jitter, timezone concerns |

### 2.3 Payload, security, and deployment

| ID | Source | Evidence and caveat |
| --- | --- | --- |
| T25 | [Cloud limits](https://docs.temporal.io/evaluate/cloud/limits) | Payload/gRPC/history limits; avoid building near maxima |
| T26 | [Rust External Storage](https://docs.temporal.io/develop/rust/best-practices/data-handling/external-storage) | Public Preview, SDK 1.2.0/experimental prerequisites, S3/custom driver and replay/retention implications |
| T27 | [Cloud security model](https://docs.temporal.io/evaluate/cloud/security) | Namespace authentication, application execution boundary, encryption model |
| T28 | [Codecs and encryption](https://docs.temporal.io/production-deployment/data-encryption) | Client-side payload encryption, Failure Converter caveat, optional Codec Server trust surface |
| T29 | [Payload encryption validation](https://docs.temporal.io/cloud/payload-encryption-validation) | Coverage/exclusions; Search Attributes remain queryable; validation metadata is not itself encryption |
| T30 | [Worker Versioning](https://docs.temporal.io/production-deployment/worker-deployments/worker-versioning) | Deployment versions, pinning/auto-upgrade, routing/deployment requirements |
| T31 | [Safe deployments](https://docs.temporal.io/develop/safe-deployments) | History replay and compatibility gates; production histories may contain sensitive data |
| T32 | [Rust WorkflowReplayer](https://docs.rs/temporalio-sdk/latest/temporalio_sdk/workflow_replayer/struct.WorkflowReplayer.html) | Official replay API; `latest` pages can be cached at different releases, so implementation must pin exact version |

### 2.4 Hosting and economics

| ID | Source | Evidence and caveat |
| --- | --- | --- |
| T33 | [Serverless Workers](https://docs.temporal.io/serverless-workers) | Distinct compute integration; Lambda/Cloud Run Public Preview and AgentCore Pre-release at research time |
| T34 | [Temporal persistence](https://docs.temporal.io/temporal-service/persistence) | Supported persistence roles/stores; SQLite intended for development/testing; verify selected PostgreSQL version |
| T35 | [Self-hosted visibility setup](https://docs.temporal.io/self-hosted-guide/visibility) | SQL-backed advanced visibility support; Elasticsearch not universally required |
| T36 | [Self-hosted production checklist](https://docs.temporal.io/self-hosted-guide/production-checklist) | Infrastructure, security, monitoring, and production ownership responsibilities |
| T37 | [CLI server command reference](https://docs.temporal.io/cli/command-reference/server) | Development Service and persistent dev database option; not a Quarry command |
| T38 | [Cloud availability/SLOs](https://docs.temporal.io/cloud/slo) | Service availability scope; not an end-to-end Quarry processing SLA |
| T39 | [Public pricing page](https://temporal.io/pricing) | Pay-As-You-Go headline rates and current support pricing snapshot |
| T40 | [Detailed Cloud pricing](https://docs.temporal.io/cloud/pricing) | Allocations, storage accounting, support and volume/commitment nuances |
| T41 | [Billable Action definitions](https://docs.temporal.io/evaluate/cloud/actions) | Metered operations versus history events; retry/heartbeat/replay accounting |
| T42 | [Temporal Server MIT license](https://github.com/temporalio/temporal/blob/main/LICENSE) | Server licensing baseline; not a review of every transitive dependency or Cloud commercial term |

## 3. Interpretation and confidence

### High confidence: direct source observations

- The live repository's named durable worker types, current bounds, major publication/ownership invariants, and three-runtime boundary.
- Official native Rust SDK availability and published 1.2.0 API/dependency baseline.
- Temporal's replay/Activity model, need for idempotent effects, timeout/cancellation distinctions, payload/history constraints, and current published pricing structure.
- The incompatibility between “add an independently writing worker process” and Quarry's retained single-writer ownership without further architecture work.

### Design recommendations, not vendor promises or implemented facts

- Starting with template enrichment and co-locating the first Worker.
- Retaining SQL-backed product status and using a small reference-only payload contract.
- Using existing job/stage rows as durable dispatch intent with narrowly scoped execution-generation metadata.
- Keeping a bounded reconciliation path for exceptional Temporal terminal outcomes.
- Delaying distributed writer changes, general object storage, serverless execution, and other domains until measured need and proven parity.

These recommendations are deductions from combining the two systems' contracts. Temporal's documentation does not certify Quarry's transaction/recovery design, and the repository does not already implement the proposed bridge.

### Remaining uncertainty requiring experiments or organizational input

- Exact crate/features/tooling compatibility in Quarry CI and every intended backend deployment target.
- Selected Temporal Server/CLI/Cloud feature compatibility, especially Standalone Activities, Rust Worker Versioning details, and optional experimental features.
- Rust test-environment/time-skipping behavior in the chosen pinned release.
- Representative latency, memory, throughput, operation mix, provider spend, Action counts, retention size, and monthly cost.
- Cloud account/region/data handling permissions, private connectivity, support/HA choices, and commercial terms.
- The smallest schema change needed to represent stable template execution generation and scheduler ownership.
- Whether a future independent-worker deployment should publish through Axum or follow a separately approved distributed-writer redesign.
- Cross-store restore objectives and the accepted-input/history retention policy.

## 4. Research limitations and hygiene

This is an architecture research study and implementation decision aid, not a completed proof of concept, penetration test, legal/compliance opinion, production sizing report, or vendor procurement assessment. It covers the current identified workers and the integration issues that affect them; future product features or SDK changes will require renewed evaluation.

Some raw Markdown documentation URLs returned retrieval errors while the corresponding HTML pages worked. Successful official HTML/package pages were used instead. Cached `latest` Rust pages can show different versions, which is why published 1.2.0 and actual compilation are the proposed implementation baseline. No inaccessible page is used as sole evidence for a critical recommendation.

No source feedback, email, Slack message, issue, or other external communication was sent. No account signup, dependency install, runtime startup, cloud provisioning, schema mutation, or paid API request was performed.

For this research change, the relevant review axes are correctness/source support, clear current-versus-proposed status, architecture/trust-boundary preservation, sensitive-data handling, proportional implementation complexity, and honest verification claims. Accessibility/interaction/visual product QA and Rust ownership/refactoring are not applicable because no product code/UI changed.
