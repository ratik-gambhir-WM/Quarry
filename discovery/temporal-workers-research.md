# Temporal for Quarry workers

Research date: November 19, 2026, America/Chicago. Status: discovery and proposed design; no Temporal integration, infrastructure, dependencies, configuration, or database changes have been made.

This assessment describes the **live working tree**, including the in-progress document-classification implementation. It is not a claim that those changes have been committed or deployed. Current code takes precedence over older plans and occasional stale wording in existing documentation. All proposed names and contracts below are illustrative until implemented and tested.

Companion documents:

- [Validation, pilot backlog, rollout, and operational runbooks](temporal-workers-validation-plan.md)
- [Repository evidence, primary research sources, and research limitations](temporal-workers-sources.md)

## Contents

1. [Recommendation and decision criteria](#1-recommendation-and-decision-criteria)
2. [Quarry's current worker architecture](#2-quarrys-current-worker-architecture)
3. [What Temporal would contribute](#3-what-temporal-would-contribute)
4. [Rust SDK and integration choices](#4-rust-sdk-and-integration-choices)
5. [Runtime and data ownership](#5-runtime-and-data-ownership)
6. [Reliable admission and dispatch](#6-reliable-admission-and-dispatch)
7. [Identity, retries, and publication fencing](#7-identity-retries-and-publication-fencing)
8. [Workflow designs by domain](#8-workflow-designs-by-domain)
9. [Payloads, checkpoints, security, and deletion](#9-payloads-checkpoints-security-and-deletion)
10. [Failure policy and timeouts](#10-failure-policy-and-timeouts)
11. [Concurrency, capacity, and performance](#11-concurrency-capacity-and-performance)
12. [Public API and frontend compatibility](#12-public-api-and-frontend-compatibility)
13. [Deployment and version compatibility](#13-deployment-and-version-compatibility)
14. [Hosting, development, and disaster recovery](#14-hosting-development-and-disaster-recovery)
15. [Costs and economic evaluation](#15-costs-and-economic-evaluation)
16. [Alternatives and adoption boundaries](#16-alternatives-and-adoption-boundaries)
17. [Open decisions and final assessment](#17-open-decisions-and-final-assessment)

## 1. Recommendation and decision criteria

**Temporal is a credible orchestration option for Quarry, but adopt it through a bounded Rust pilot rather than replacing all workers at once.** Its strongest immediate fit is the existing template classification → embedding pipeline. Document ingestion is also a good eventual fit, but its atomic classification/publication contract makes a faithful migration more involved. Notebook saves and permanent deal deletion should follow only after the shared admission, idempotency, and recovery patterns have been proven.

Two findings materially change the evaluation:

- **Native Rust is now practical.** Temporal announced Rust SDK general availability on September 4, 2026. The currently inspected published SDK is `temporalio-sdk` 1.2.0, released November 9, 2026. Older advice that Rust necessarily requires an unsupported SDK or a Go/TypeScript orchestration service is outdated. General availability does not make every optional API stable. [GA announcement](https://temporal.io/changelog/rust-sdk-generally-available), [published crate listing, resolving to 1.2.0 at research time](https://docs.rs/crate/temporalio-sdk/latest)
- **Quarry's writer ownership is the main architectural constraint.** The existing PostgreSQL client retains a schema-wide session writer lease and a generation fence. A second independently bootstrapped worker process cannot simply open its own writing pool alongside Axum. Temporal does not remove this constraint. Start with a Temporal Worker inside the existing server process, sharing its constructed services and PostgreSQL client, or explicitly design a separate read/compute worker with a narrow publication path through the writer.

The proposed pilot keeps PostgreSQL canonical, retains SQL authorization and atomic transactions, preserves public job/status contracts, and uses Temporal for execution scheduling and recovery. This creates two deliberately different records: Temporal's execution history and Quarry's accepted input/product result. It must not create two independent authorities for product success.

### 1.1 Adoption order

| Order | Candidate | Recommendation | Reason |
| --- | --- | --- | --- |
| 1 | Saved template enrichment | Pilot first | Already separates durable classification and embedding stages; no binary input upload needs to move through Temporal |
| 2 | Background document ingestion | Expand after pilot | Clear multistep orchestration, native parsing, provider calls, accepted image checkpoints, expensive retries |
| 3 | Notebook save jobs | Migrate only with contract parity | Strong existing recovery; private snapshots, revision conflicts, explicit retry, and atomic save are easy to accidentally weaken |
| 4 | Permanent deal deletion | Migrate last among existing durable workers | Irreversible effects and lifecycle barriers need the strongest failure-injection evidence |
| Later | Scheduled imports, authorized reprocessing, durable agent runs | Consider when those features are requested | Potentially greater orchestration benefit, but not implemented product features today |
| Retain current model initially | Interactive token streams, ordinary search, previews, request-local fan-out | Keep outside Temporal | Different latency/lifecycle contracts; converting them is not necessary to prove value |

### 1.2 What would justify proceeding

Proceed only if the pilot demonstrates lower recovery/operations complexity, comparable user-visible latency, bounded cost, safe deployments, and no degradation of authorization or publication guarantees. Specifically, kill/restart tests must show that completed SQL work is reused; stale attempts cannot publish; admission survives Temporal outages; and manual retry remains the same product action users understand.

Defer broad adoption if the current single-host deployment is adequate, if on-call capacity cannot support another stateful system or service dependency, or if the pilot merely duplicates every SQL scheduler without allowing any orchestration code to be retired. The existing workers already provide meaningful durability; replacing `tokio::spawn` alone is not sufficient value.

## 2. Quarry's current worker architecture

### 2.1 Runtime boundaries

The maintained application has three build roots: `frontend/`, `frontend/src-tauri/`, and `backend/`. Worker orchestration belongs to the Axum/Rust application core. The shared React app and Tauri desktop gateway continue using Axum's `/api/v1` contract. Neither should connect to Temporal, hold Temporal credentials, or become the durable executor.

The backend manifest specifies Axum 0.8.9, Tokio 1.53.1, SQLx 0.8.6, and Rust edition 2021 with declared minimum Rust 1.97.1. The lockfile currently resolves Axum 0.8.9, Tokio 1.53.3, and SQLx 0.8.6. There is no Temporal dependency or repository-owned production deployment manifest in the inspected tree. Adding Temporal would affect backend construction, lifecycle, dependencies, and operational configuration; frontend/native changes would be needed only if public contracts change.

### 2.2 Inventory of durable work

| Worker | Current implementation | Important bounds and recovery | Existing product guarantee |
| --- | --- | --- | --- |
| Document ingestion | `documents/ingestion/job_service.rs`, `service.rs`, `repository.rs` | One bootstrap-owned supervisor; default five concurrent document tasks, configurable 1–8; 200 ms idle polling; maintenance each minute; 570 s attempt deadline inside 600 s SQL lease | Accepted bytes survive restart; image interpretation can be reused; complete document/classification/search/job publication commits atomically |
| Document classification | `documents/classification/service.rs` | Runs inside each ingestion task beside embedding; up to three 15 s provider attempts; bounded sample; default five classification request permits | Classification failure is saved as a failed enrichment and does not fail ingestion; explicit reclassification has generation CAS |
| Notebook saves | `notebooks/save_jobs.rs`, `job_repository.rs`, `repository.rs` | Four detached loops; one-second wake/poll; 120 s attempt deadline, 180 s SQL lease; 32 active jobs per actor, 256 globally | Accepted native snapshot is immutable; native content, full search set, saved revision, terminal result, and slot release publish together |
| Template enrichment | `templates/slide_templates/processing/worker.rs` and service/repositories | On-demand coordinator, concurrency four, alternating stages; up to three attempts per stage; 150 s operation timeout; 30 s lease padding; exponential retry with bounded jitter | Classification/lexical publication and embedding readiness have separate fenced transactions; subject/capability vector pair is atomic |
| Deal deletion | `deals/deletion/worker.rs`, `service.rs`, `repository.rs` | Startup recovery plus request wake-ups; pages of 16, up to four cleanup tasks; one-second scans while pending | Durable receipt, deletion barrier, scoped SQL cascade, stale-worker rejection, absence verification, retained lifecycle reservation |

These numbers are current observations, not proposed Temporal defaults. The detailed evidence links are in the [source register](temporal-workers-sources.md#1-repository-evidence).

### 2.3 Document ingestion has more than a queue

The SQL queue bounds active jobs to 64 globally and eight per actor, retained jobs to 4,096, and retained accepted input bytes to 1 GiB. Uploads are limited to 50 MiB. These admission limits must survive any scheduler replacement; a Temporal Task Queue does not enforce these product policies automatically.

One document task parses bytes, stores an accepted image interpretation when applicable, samples classification evidence, runs embedding and classification concurrently, and publishes the complete result. Office parsing and embedding request semaphores are shared across document tasks, at two each. Classification is optional enrichment; embedding failure still fails ingestion. A successful terminal event means the canonical transaction finished, including the classification row when that capability participates.

Synchronous processing uses the same durable admission/publication repositories but remains request-owned. Abandoned synchronous work does not automatically become background work. Explicit asynchronous replay can promote it without replacing a live attempt. Completed synchronous replay reports a skipped document. A migration must preserve that distinction unless the API behavior is separately changed.

Successful/skipped job retention defaults to ten minutes; failed bytes and image checkpoints are retained for 24 hours. After job pruning, exact-content canonical reconciliation can still identify the published document. Retention is a lifecycle contract, not a cache detail.

### 2.4 Notebook saves are already durable and transactional

Notebook admission stores the actor-scoped operation ID, full accepted native snapshot, request hash, expected revision, and pipeline fingerprint. Exact replay returns the same job. A different request under the same operation ID conflicts. A pending save is not a saved revision; new notes have no visible placeholder before commit.

The worker exports Markdown and chunks native content off the Tokio worker pool, embeds batches of up to 16, and commits through the notebook repository. Failed saves leave the prior note/search set intact. Explicit retry keeps the submitted snapshot and expected revision; it does not silently rebase. Retryable failures permit up to five attempts with minimum 1/2/4/8 s backoff. Terminal jobs and accepted snapshots expire after 30 days.

### 2.5 Templates are the cleanest initial orchestration boundary

Classified import already saves JSON, assets, metadata, PNG preview, and pending processing state before asynchronous enrichment. Batch import commits every slide and pending job together after preparation; changing that into partially published child jobs would change the API's atomic import contract.

Classification then publishes normalized metadata, lexical postings, and embedding input under a claim fence. Embedding later publishes exactly the current subject and capability vectors together. An embedding failure retains completed classification artifacts. Explicit retry restarts the failed stage under current policy. Claims use opaque tokens and database-clock leases.

Templates are authenticated-user scoped in the live tree. Older language about app membership or a template application registry is historical and must not be copied into a new integration.

### 2.6 Deletion and process-local work require separate treatment

Deletion acceptance hides/fences a deal before background cleanup. Cleanup waits for local producers to drain, takes retained lifecycle authority, removes scoped aggregates, verifies absence, and retains the deletion receipt/reservation. It does not erase backups, WAL, provider copies, exported files, private notebook content, companies, users, or templates.

Other asynchronous tasks are not durable queue workers: SSE subscription pollers, request-local assistant attachment processing, provider token streaming, auth/session revalidation, password hashing, preview conversion, and blocking parsing. There is also an isolated SharePoint adapter that is not assembled into product bootstrap. Temporal research does not make SharePoint sync an implemented feature.

### 2.7 Existing shutdown is not uniform

`BackgroundWorkers` currently owns the document `WorkerHandle`. Document shutdown stops claims, drains for five seconds, then aborts owned asynchronous tasks; durable leases allow recovery. Templates have their own stop/drain path. Notebook saves use weak-reference loops, and deletion uses an on-demand task helper. A Temporal pilot needs an explicit lifecycle owner in bootstrap rather than assuming all existing workers already share one stop mechanism.

Aborting an async future is not proof that a native subprocess, blocking parser, or upstream API request stopped. Existing admission permits and publication fences remain essential even if a Temporal attempt is timed out or canceled.

## 3. What Temporal would contribute

### 3.1 Execution model

Temporal separates a durable Service from application Workers. Clients request executions; Workers poll Task Queues and run registered code. A Workflow coordinates durable steps, while Activities perform effects such as HTTP, database access, parsing, or native conversion. Workflow state is reconstructed by replaying recorded history. An already recorded Activity result is reused during replay; incomplete or uncertain Activity work may execute again. [Understanding Temporal](https://docs.temporal.io/evaluate/understanding-temporal), [Activity definitions](https://docs.temporal.io/activity-definition)

For Quarry, a useful mapping is:

| Concept | Quarry meaning | Must not be confused with |
| --- | --- | --- |
| Namespace | Environment/security/retention boundary for executions | A replacement for deal membership or user ownership |
| Workflow | One admitted processing operation and its orchestration | A canonical document, saved note, or SQL transaction |
| Activity | Effectful domain step with idempotent completion | An exactly-once provider request |
| Task Queue | Routing and execution backlog | Current 64/8 or 256/32 SQL admission limits |
| Workflow ID | Stable orchestration identity for one logical generation | A content-addressed document ID or an authorization credential |
| Run ID | Temporal identity for a particular execution run | The permanent product operation ID |
| Event History | Execution record sufficient for deterministic replay | PostgreSQL product storage, audit policy, or a backup of uploaded bytes |
| Heartbeat | Liveness/progress hint for an Activity attempt | A PostgreSQL claim renewal or durable canonical checkpoint |
| Search Attribute | Indexed operator metadata | Product search or authorization |

### 3.2 Useful capabilities

Temporal can own durable waits, retry scheduling, activity timeout detection, orchestration recovery, and operator execution inspection. Those features could replace portions of Quarry's repeated polling/coordinator/attempt scheduling code. Domain services and repositories still own the actual business operations.

Signals send asynchronous messages to a Workflow; Queries inspect state; Updates can change Workflow state and return a result. Quarry could eventually use them behind an authenticated API for operator controls or approvals. They do not make a PostgreSQL operation atomic with a Workflow mutation, and a Query is not an appropriate authoritative source for saved revision or access rights. [Rust message passing](https://docs.temporal.io/develop/rust/workflows/message-passing)

Child Workflows are useful for independently recoverable sub-operations. Use them only when a parent needs durable coordination or independently managed child lifecycles. A child per chunk would add unnecessary history and scheduling volume; bounded embedding batches are the more natural unit here. Parent completion/cancellation policy must be explicit. [Child Workflows](https://docs.temporal.io/child-workflows)

Continue-As-New starts a fresh history while carrying selected state forward. It may matter for future long-lived sync/agent workflows, but ordinary one-document or one-save executions should finish. Do not build an immortal Workflow to replace a simple bounded SQL scan. [Rust Continue-As-New](https://docs.temporal.io/develop/rust/workflows/continue-as-new)

### 3.3 Guarantees Temporal does not supply for Quarry

Temporal does not make external effects exactly once, roll back a provider request, atomically commit PostgreSQL with Temporal history, authorize an actor against current deal membership, or prevent an already timed-out worker from reaching an external system. It also does not make Quarry's process-local lifecycle drains distributed, resize vector columns, preserve a deleted accepted input, or automatically certify production multi-instance safety.

A Workflow that records “commit document” still needs one idempotent, fenced database publication operation. A Workflow that times out a classifier may still incur provider cost. A Workflow that is terminated may leave product state requiring reconciliation. These are integration responsibilities.

## 4. Rust SDK and integration choices

### 4.1 Recommended SDK baseline

Evaluate the official native Rust SDK, beginning with published 1.2.0 documentation and compatible crate versions. Relevant crates include `temporalio-sdk`, `temporalio-client`, `temporalio-common`, `temporalio-macros`, and `temporalio-workflow`; worker examples also require direct `futures` dependency for macro expansion. Confirm the precise set against a compiled minimal spike before changing Quarry's manifest. [Worker setup](https://docs.temporal.io/develop/rust/workers/worker-process)

Quarry's declared Rust minimum is newer than the SDK's documented 1.92 baseline. That is an initial compatibility indication, not a successful build result. Verify transitive dependencies, protobuf tooling requirements, Tokio integration, TLS/crypto providers, platform targets, lockfile changes, and memory/build costs. Edition 2024 in a tutorial does not imply Quarry must change its edition. [SDK repository](https://github.com/temporalio/sdk-rust), [SDK README](https://raw.githubusercontent.com/temporalio/sdk-rust/main/crates/sdk/README.md)

The Rust guides sometimes show 1.0.0 examples, while the latest crate is 1.2.0. Some examples also vary in builder naming. Treat copied snippets as learning material and compile against one pinned release; this report intentionally uses design pseudocode rather than presenting uncompiled integration code as working.

### 4.2 Stable core versus optional features

The current crate exposes native Workflows, Activities, Workers, and history replay. Optional features include experimental APIs; OpenTelemetry tracing is explicitly experimental in the inspected crate documentation. Do not enable `experimental`, WASM workflow execution, Nexus, or a plugin framework simply because a sample does. Use the smallest supported surface needed by the pilot. [Rust API reference](https://docs.rs/temporalio-sdk/1.2.0/temporalio_sdk/)

The separate fact that Temporal SDK Core is written in Rust and powers other SDKs is not evidence of historical native Rust Workflow API maturity. The 2026 native SDK GA release is the relevant evidence now.

### 4.3 Workflows versus Standalone Activities

Standalone Activities now allow durable background execution directly from a Client without defining a Workflow. The Rust guide documents support from SDK 1.0.0 and CLI 1.9.1, with the same Activity implementation/registration model. Check target Server/Cloud compatibility before relying on them. [Rust Standalone Activities](https://docs.temporal.io/develop/rust/activities/standalone-activities), [September release summary](https://temporal.io/blog/durable-digest-september-2026)

| Option | Fit | Limitation for Quarry | Recommendation |
| --- | --- | --- | --- |
| Standalone Activity wrapping one admitted job | Coarse durable queue replacement with few concepts | Stage recovery stays inside Quarry; no Workflow coordinates later steps | Compare in spike for a genuinely single-step job |
| One Workflow and one coarse Activity | Simple Workflow lifecycle; path to later steps | Does not automatically avoid repeating parse/embed work inside the Activity | Useful low-risk bridge, with honest benefit measurement |
| One Workflow and several durable Activities | Stage-specific recovery and timeout policies | Requires reusable, bounded staged artifacts and careful publication fencing | Best eventual fit for document/template pipelines |
| Cross-language Workflow plus Rust Activities | Possible where another language is already required | Extra runtime, serialization contract, queue routing, deployment, and testing | Unnecessary for the initial Rust backend |
| Reimplement parsing/providers in another language | Little immediate value | Duplicates established behavior and tests | Avoid |

### 4.4 Determinism changes how orchestration is written

Workflow code must not perform direct SQL, HTTP, filesystem I/O, native conversion, ordinary wall-clock reads, or uncontrolled randomness. Rust Workflow concurrency should use the SDK's deterministic primitives rather than directly copying Quarry's `tokio::spawn`, `JoinSet`, `tokio::select!`, channels, or sleeps. Those constructs remain valid inside Activities. The SDK's wake-source detector helps catch some mistakes, but is not a substitute for replay-safe code. [Workflow constraints](https://docs.rs/crate/temporalio-sdk/latest), [Workflow basics](https://docs.temporal.io/develop/rust/workflows/basics)

The practical consequence is that current services cannot just be moved wholesale into a Workflow function. Extract a thin deterministic sequence around existing effectful domain operations. Configuration that affects branching must be pinned in accepted input or obtained as a recorded Activity result; do not read changing environment/configuration during replay.

## 5. Runtime and data ownership

### 5.1 First topology: co-located Temporal Worker

```mermaid
flowchart TD
  UI[Shared React and Tauri gateway] --> API[Axum authenticated API]
  API --> SQL[(Quarry PostgreSQL)]
  SQL --> Dispatch[Bounded durable dispatch scan]
  Dispatch --> Temporal[Temporal Service]
  Temporal --> Worker[Temporal Worker inside Axum process]
  Worker --> Services[Existing domain services and repositories]
  Services --> Providers[AI providers and native tools]
  Services --> SQL
  API --> Status[Existing SQL status and SSE]
  SQL --> Status
```

Arrows between the Service and Worker represent task delivery/results, not inbound execution of Rust code by the Temporal Service. A normal Worker polls the Service.

Bootstrap constructs the Temporal connection and Worker once, registers domain Activities using existing service handles, and owns stop/drain. The Worker shares the exact retained PostgreSQL client/writer ownership with Axum. Services do not import `AppState`, read environment variables, or construct infrastructure clients.

This is a deliberate transitional topology. It gives durable execution history and restart resumption without claiming independent worker scale or API/worker failure isolation. A native parser can still exhaust the shared process; Temporal cannot prevent that. Keep offloading, memory bounds, and child-process limits.

Suggested module ownership, **not existing files**:

- `app/config.rs`: parse validated server-only Temporal settings.
- `app/bootstrap.rs`: build connection, adapters, registries, and lifecycle handles.
- `adapters/temporal/`: client connection, serialization, transport errors, registration support.
- Domain-owned `workflow.rs` / `activities.rs`: orchestration and typed wrappers for the specific domain.
- Existing domain repositories: acceptance, claims/fences, checkpoints, product publication, status.

Do not turn an adapter into a second domain-service layer or put template/document SQL in a generic Temporal module.

### 5.2 Second topology: separate read/compute Activities

A later worker process can perform parsing/provider work without writing canonical tables if a narrow server-side path provides immutable accepted inputs and accepts typed staged results. Axum remains the canonical writer. This path needs service authentication, bounded uploads/downloads, input binding, ownership checks, attempt/lifecycle fences, and idempotent publication.

It must also account for current preparation paths that write accepted image checkpoints or stage results. Those writes must go through the writer, not disappear because the external process is described as “compute only.” Local temporary paths cannot be passed across hosts.

This adds a network API and a trust boundary. It is justified only by actual isolation/scaling requirements. Do not create it as a mandatory prerequisite for the first pilot.

### 5.3 Third topology: independently writing worker processes

This requires an explicitly scoped redesign of writer ownership and domain coordination. Durable claims, resource CAS, remote result fencing, deletion races, and distributed admission must be verified across independent pools/processes. The current writer lease cannot be bypassed with a second connection mode or copied generation value.

Even a successful Temporal migration does not justify removing the schema-wide transaction advisory lock. Scheduler ownership and aggregate database concurrency are separate changes, with separate proofs and performance measurements.

### 5.4 Ownership after adoption

| Concern | Owner |
| --- | --- |
| HTTP shape validation, bearer session, resource access at admission | Axum boundary and domain access service |
| Accepted bytes/snapshots and request idempotency | PostgreSQL/domain repository |
| Durable execution sequencing and Activity retry timing | Temporal, within explicitly selected policy |
| Native parsing/export, provider calls, result validation | Existing domain services/Activities |
| Publication authorization, revision, attempt/generation, lifecycle checks | PostgreSQL transaction through repository |
| Product status and SSE | Existing Axum interfaces backed by SQL |
| Operational execution inspection | Temporal UI/CLI plus application telemetry |
| Secret configuration and client construction | `AppConfig` and bootstrap |
| Retention, deletion, backup reconciliation | Explicit policies across both systems |

## 6. Reliable admission and dispatch

### 6.1 The new dual-write problem

Today SQL admission plus local wake-up is recoverable because workers scan SQL. After adding Temporal, two unsafe orders become tempting:

1. Commit a SQL job, then start a Workflow once. A crash between them strands an accepted job.
2. Start a Workflow, then commit SQL admission. A crash or SQL rejection can leave an execution without a valid accepted input or capacity reservation.

There is no shared PostgreSQL/Temporal transaction in this proposed architecture. An API response or Signal/Update does not solve that boundary. A reliable bridge is required for correctness, not as speculative messaging infrastructure.

### 6.2 Smallest suitable bridge

Reuse durable domain job/stage rows as dispatch intent where they can express the required states. Add narrowly scoped durable metadata only where missing: scheduler owner, logical execution generation, pinned operation input/pipeline identity, and any dispatch acknowledgment needed for diagnosis. Do not introduce a general enterprise outbox, event bus, or CDC platform for this pilot.

The bridge protocol should be:

1. Boundary validates and authorizes; repository atomically accepts immutable input and reserves existing capacity.
2. The same transaction binds the operation to `legacy` or `temporal` scheduling and a stable execution identity. No job is eligible for both.
3. After commit, a bounded dispatcher promptly tries the deterministic Temporal start.
4. A persistent scan rediscovers eligible dispatch intents after restart/outage. Start retries use the same ID and immutable input; uncertain acknowledgments never mint a new operation.
5. Existing matching execution is a successful dispatch outcome. An identity/input mismatch is an integrity failure, not an excuse to use a random ID.
6. Activities load the admitted SQL record and validate its scheduler owner, generation, resource lifecycle, and payload/profile binding before protected work.
7. Canonical completion and SQL terminal status remain atomic. Temporal receives only a small outcome/reference.
8. A bounded reconciliation path handles exceptional terminal Temporal failure, termination, dispatch rejection, or missing job records. Accepted capacity must not remain occupied forever merely because the Workflow stopped before its failure Activity could run.

**Dispatch acknowledgment alone is insufficient.** A Workflow can start successfully and then fail before SQL status changes. Reconciliation needs a defined owner and guarded transitions, rather than scanning all histories forever. For example, track nonterminal Temporal-owned SQL jobs and reconcile only those beyond an expected progress deadline.

### 6.3 Required crash behavior

| Crash or uncertain response | Required behavior |
| --- | --- |
| Before SQL acceptance commits | No accepted operation; no Temporal execution is needed |
| After SQL commit, before Workflow start | Dispatch scan starts the same operation |
| Start accepted by Temporal, response lost | Retry start with same identity; verify/reuse existing execution |
| After start, before SQL dispatch acknowledgment | Duplicate dispatcher pass cannot create a second logical operation |
| After canonical commit, before Activity completion reaches Temporal | Activity retry reads committed result and returns it; no provider rerun |
| After Workflow finishes, before an optional acknowledgment is stored | SQL result remains the product authority; acknowledgment is repairable |
| Temporal fails/terminates while SQL is nonterminal | Guarded reconciliation closes or explicitly blocks the SQL operation and resolves slot ownership |
| Job deleted/pruned before late Activity runs | Activity stops safely; it never reconstructs accepted bytes or revives the resource from history |

### 6.4 Queue behavior during a Temporal outage

If SQL admission succeeds, return the normal accepted response and keep retrying dispatch while accepted inputs/capacity remain valid. Once product queue capacity is full, use the existing explicit capacity behavior. Do not silently switch already Temporal-owned jobs to legacy execution.

Define a bounded maximum dispatch outage horizon before implementation. It must fit current input-retention guarantees or use an explicit protected internal retention policy. Extending accepted-input retention, changing terminal failure timing, or accepting unlimited offline backlog would be product/operational changes, not incidental implementation details.

## 7. Identity, retries, and publication fencing

### 7.1 Keep four identities separate

1. **Resource identity:** document/file/version content address; notebook/note; template; deal.
2. **Logical operation identity:** accepted upload/save/retry generation whose payload is immutable.
3. **Execution identity:** stable Temporal Workflow/Activity ID for that logical generation.
4. **Attempt identity:** fresh database claim token/generation for work authorized to publish now.

Temporal Run IDs and SDK attempt counters are useful diagnostics but must not substitute for permanent product IDs. Workflow ID conflict policy governs running duplicates; reuse policy governs closed IDs. Choose both explicitly and remember Temporal history retention is not permanent product deduplication. [Workflow ID and Run ID](https://docs.temporal.io/workflow-execution/workflowid-runid)

Possible naming convention, **not an existing contract**:

```text
document:<job-id>:<execution-generation>
notebook-save:<job-id>:<execution-generation>
template-enrich:<template-id>:<operation-generation>
deal-delete:<deletion-id>:<execution-generation>
```

Use opaque IDs, not filenames, deal names, emails, or source URLs. The current IDs and pinned input/profile fingerprint should be checked inside the repository; a string-shaped Workflow ID is not proof of matching input.

### 7.2 Explicit retry needs its own design

A failed product job may be closed in Temporal already. An API retry cannot blindly start the old closed Workflow ID and hope the defaults are correct. A practical model is one execution per product retry generation, retaining the same job/operation identity and immutable snapshot while advancing a durable execution generation. Automatic Activity retries stay within that generation.

For templates, a stable manual-retry generation may need new schema state. Existing rotating claim tokens are not a suitable Workflow identity: they change for infrastructure attempts and would create duplicate logical executions. A content fingerprint alone also cannot distinguish “same input, explicitly retry failed enrichment” from a duplicate dispatch.

This small amount of metadata is necessary if the pilot cannot derive a durable, unambiguous operation generation from current rows. It is not permission to invent a generic workflow registry.

### 7.3 Database fencing remains decisive

Before publication, repeat current resource existence, ownership/capability, deletion/lifecycle, expected revision, profile/fingerprint, active attempt token, and database-clock expiry checks in the existing retained transaction. The token must still match at the final conditional mutation after lock waits and constraint validation.

A timed-out Activity can still have a running predecessor. A fresh attempt must acquire new publication authority after the predecessor's valid claim expires or is explicitly fenced. Reusing the predecessor's token gives two physical executions the same authority and defeats the fence. Heartbeat acknowledgment is not a SQL lease extension.

### 7.4 Two retry clocks need one documented relationship

During migration, SQL lease expiry and Temporal timeout detection coexist. Choose one of these designs for each Activity:

- **Short database claim per Activity attempt:** repository claims immediately before work; Activity deadline is shorter than SQL lease; a replacement waits for valid claim turnover.
- **Longer stage with renewal:** requires bounded, database-clock claim renewal and a tested relationship to Activity cancellation/heartbeats. This is new domain behavior and is not present merely because Temporal supports heartbeats.

Start with the first where possible. A Temporal retry arriving before SQL expiry returns a typed busy/retry-later outcome, without acquiring bytes or calling a provider. It must not steal a live SQL claim, mark the job failed spuriously, or consume the wrong business retry budget.

### 7.5 Avoid layered retry multiplication

Current document classification has up to three provider attempts; templates have up to three stage attempts; notebook retries are explicit. If Temporal retries an enclosing Activity and a provider SDK also retries, paid attempts can multiply. Establish a single policy owner for each transient failure category, and record which retries count toward the visible product attempt limit.

Initially, preserving internal bounded provider retries can be acceptable while Temporal handles worker loss, provided that envelope is finite and tested. Later, move retry scheduling to Temporal only where it actually replaces the existing loop. Do not enable unlimited defaults around every existing service call.

## 8. Workflow designs by domain

### 8.1 Template enrichment pilot

Proposed logical flow:

```text
Committed classified import and pending stage
  -> durable dispatch
  -> Workflow for one template enrichment generation
  -> classify and publish classification/lexical metadata
  -> embed current subject and capability inputs
  -> atomically publish current vector pair and ready status
  -> finish with a small SQL result reference
```

Use an Activity per existing recoverable stage initially. The Activity calls the stage service/repository through a typed wrapper, obtains fresh claim authority, and returns a small semantic result. Completed classification must be discoverable on retry. Embedding input fingerprint and model/dimensions stay bound to the current classification.

Preserve these cases:

- A duplicate dispatch does not classify twice after successful SQL publication.
- A classification result that arrives after template replacement/deletion or claim loss cannot publish.
- Embedding failure leaves classification and lexical artifacts available.
- Ready requires both vector roles from the same current input/profile; one role is never exposed alone.
- Manual retry resumes the failed stage according to existing policy.
- Unconfigured providers fail explicitly; unclassified imports are not secretly enrolled.
- A batch import still saves every slide/preview/pending row atomically before enrichment starts.

Do not add a parent Workflow for a deck unless there is a requested deck-level execution lifecycle. Existing per-template status can continue working with independent executions.

This pilot still needs dispatch ownership metadata, terminal reconciliation, replay tests, and lease alignment. It is the cleanest existing boundary, not a zero-effort integration.

### 8.2 Document ingestion

There are two sensible granularities:

**Initial coarse Activity:** load a specifically admitted background job, obtain claim authority, run the existing parse/embed/classify/commit path, return the committed outcome. This preserves atomicity and minimizes changes. It provides durable orchestration around one attempt but does not recover arbitrary parse/embedding progress inside that Activity.

Do not wrap `process_claim` mechanically and retry every returned error: it currently records failed job status. A wrapper must distinguish committed result, business-terminal failure, stale/deleted work, temporary claim contention, and infrastructure interruption. Otherwise Temporal will retry a product-terminal job or spend provider cost before discovering the SQL record cannot publish.

**Later staged Workflow:** create bounded, immutable preparation artifacts and return references between stages:

```text
Read accepted input and bind profile
  -> parse / reuse accepted image interpretation
  -> store validated private parsed artifact
  -> embed batches and classify bounded sample concurrently
  -> store private prepared outputs
  -> one canonical publish Activity
```

The staged version can avoid repeating successful expensive steps after worker loss, but only if their results are durably available outside Temporal. It needs artifact identity, schema/version, size limits, ownership, TTL, cleanup, and current-generation checks. No such general parsed/embedding artifact system should be assumed to exist today. Initially retain the existing image checkpoint and accept that other uncertain pre-commit work may repeat.

Classification failure must become a typed completed/failed/disabled enrichment result that the final transaction can save. It must not fail the parent Workflow merely because an Activity exception escaped. Embedding failure still prevents document publication. Preserve the behavior that exact committed replay keeps existing classification and that enabling classification does not trigger paid backfill.

Document IDs remain `sha256(deal_id || 0x00 || content_sha256)` for file, version, and document. Workflow identity must never mint replacement random document IDs or introduce cross-deal shared document rows.

### 8.3 Explicit document reclassification

The current endpoint is synchronous, uses `expectedGeneration`, and leaves the stored row unchanged on provider failure. Keep that API outside the first pilot. Converting it into a background Workflow would require a deliberate response/status contract change or a carefully bounded server wait with uncertain-result reconciliation.

Even if moved later, the initial stale-generation check must reject before provider work and the final SQL CAS must still reject a concurrent replacement. The submitted sample/taxonomy/prompt/policy version must remain stable for an admitted operation.

### 8.4 Notebook save

Proposed Workflow input is the accepted SQL job reference and pinned execution generation. The Activity loads the submitted native snapshot; it must not fetch the latest editable note and treat that as the accepted save.

An initial single prepare-and-publish Activity is sufficient to test execution recovery. A later split could export/chunk and embed into private immutable prepared artifacts, then perform the existing atomic final transaction. Public intermediate stages remain progress only. A completed preparation Activity never means Saved.

Required invariants:

- Keep actor-scoped `operationId` reconciliation and immutable request hashes.
- Preserve expected revision on retry and edits made after submission in the UI.
- Do not automatically retry revision conflicts or silently rebase.
- Keep the pinned pipeline fingerprint; a worker with a changed pipeline must not reinterpret old input silently.
- Keep old/new complete search-set visibility and all final deferred constraints.
- Release admission slots atomically with terminal publication/failure/cascade.
- Preserve metadata-only artifact reuse only when the full native/title/profile fingerprint permits it.

The current explicit five-attempt policy must be consciously mapped to Temporal attempts. Default automatic retries would change visible save/error behavior and are not a drop-in replacement.

### 8.5 Permanent deal deletion

The Workflow starts only after owner/revision-checked receipt acceptance commits. It references the existing deletion ID and lifecycle reservation. Suggested steps are drain/check authority, execute scoped purge, verify absence, and complete receipt. Keep related SQL deletion/detachment work inside the existing transaction rather than splitting individual tables into Activities.

Deletion is a forward-recovery operation. Do not implement a “compensating Activity” that tries to recreate a deleted deal from partial old state. Likewise, do not roll back a fully committed notebook/document save merely because Temporal lost the acknowledgment. Reconcile the result instead.

A Workflow cancel or terminate must not make a previously hidden/deleting deal accessible again. The durable barrier remains; unresolved cleanup is visible as pending/retrying/blocked according to the product contract. Human termination should trigger a guarded reconciliation runbook, not erase the receipt.

Separate workers make current process-local draining insufficient. Distributed admission/lifecycle authority is a prerequisite for that topology, even if SQL commit fences reject late writes. Also define how preview caches in every process are invalidated; a single local cache eviction is not a distributed cache protocol.

### 8.6 Assistant, research, and future jobs

Do not route individual streamed tokens through Workflow Signals or Activities. Current interactive chat has user stop behavior, request/stream revocation, bounded context, and no durable restart stream recovery. A future durable agent execution could use Activities for whole model/tool calls and separate SQL/event delivery for UI streaming, but it would need checkpoint, billing, cancellation, and partial-output semantics designed as a feature.

Current research/summarization routes are also not automatically queued jobs. A future long-running research report, scheduled import, or batch extraction may justify Temporal, with explicit authorization and immutable scope at admission. SharePoint sync additionally needs the actual product integration, remote version/cursor semantics, safe URL/content handling, deduplication, and revocation behavior.

### 8.7 Periodic maintenance

Temporal Schedules support durable recurring starts with overlap, catch-up, pause, and backfill controls. Potential uses include bounded retention sweeps or a future authorized sync. Select overlap and catch-up explicitly; a backlog of overlapping full scans can be worse than the current loop. Use UTC for machine maintenance unless a user-facing timezone requirement exists. [Schedules](https://docs.temporal.io/schedule)

Do not make the SQL→Temporal dispatcher depend exclusively on a Temporal Schedule: if the Service is unreachable, its own scheduled dispatch cannot repair admission. Keep the small application-side bridge independently restartable. Likewise, retention must not erase inputs still needed by an admitted execution.

## 9. Payloads, checkpoints, security, and deletion

### 9.1 References by default

Temporal currently documents a 2 MB payload bound, 4 MB gRPC/history-transaction bounds, and per-Workflow history limits of 51,200 events or 50 MB, with warnings at 10,240 events or 10 MB. These are ceilings, not sensible target sizes. Quarry's uploads and native snapshots can exceed them. [Cloud limits](https://docs.temporal.io/evaluate/cloud/limits)

Therefore pass only small, versioned references. A proposed Workflow input is:

```json
{
  "schemaVersion": 1,
  "jobId": "opaque-job-id",
  "executionGeneration": 1,
  "pipelineFingerprint": "pinned-profile-reference"
}
```

Load actor/resource binding from trusted accepted SQL state. Any actor/resource identifiers included for routing must be revalidated; they are not claims of authorization. Results should contain outcome codes and committed identifiers, not bytes, full chunk text, vectors, native documents, provider responses, or full prompts.

Use an internal serialized-size budget of a few KiB for normal arguments/results, tested before dispatch/completion. That is a proposed engineering target, not a Temporal limit. Error details, heartbeat details, memo, headers, and tracing baggage need the same data minimization.

### 9.2 Existing storage before a new storage system

PostgreSQL remains canonical for original bytes, accepted snapshots, documents, chunks, vectors, templates, and results. Explicit repository-loaded references are the simplest initial design. They preserve visibility of access controls and avoid adding S3 or another storage owner solely for Temporal.

Temporal's Rust External Storage support is currently Public Preview, requires SDK 1.2.0 with `experimental`, and has specific replay/storage lifecycle behavior. It can be evaluated later, but it should not become a hidden replacement for Quarry's canonical storage policy. Reference-based Activities do not require enabling automatic payload offload. [Rust External Storage](https://docs.temporal.io/develop/rust/best-practices/data-handling/external-storage)

### 9.3 Authorization remains current-state dependent

The API verifies bearer sessions and operation permissions before accepting work. Activities recheck the appropriate loaded-state permission/capability before providers and at publication. Preserve today's distinction between accepted actor authority, current deal membership, resource lifecycle, stream session checks, and final-result authorization. Do not invent a new rule that every admitted job must fail merely because its original browser token expired.

Never serialize a bearer session, API key, cookie, provider key, certificate private key, or a user's local filesystem path into history. A trusted service identity used to operate Temporal does not grant blanket permission to expose a user's result.

### 9.4 Metadata is still sensitive

Use server-only Temporal API keys or mTLS credentials, environment-separated Namespaces, restrictive service-account/operator permissions, TLS, audited admin actions, and a selected data region. Temporal Namespace access is not per-deal authorization. [Cloud security model](https://docs.temporal.io/evaluate/cloud/security)

Client-side Payload Codecs can encrypt payloads before the Service receives them. Failure messages/stacks need explicit Failure Converter coverage; a codec alone does not automatically hide them. Search Attributes remain queryable, so use only approved opaque IDs and low-cardinality status/type/version fields. A Codec Server introduces its own authenticated decryption surface and is optional for a reference-only pilot. [Codecs and encryption](https://docs.temporal.io/production-deployment/data-encryption), [encryption validation exclusions](https://docs.temporal.io/cloud/payload-encryption-validation)

Document titles, deal names, emails, prompts, provider bodies, source URLs, and content hashes that enable correlation should not become Search Attributes by convenience. Do not include high-cardinality job/resource IDs as metric labels either; put controlled identifiers in correlated logs.

### 9.5 Retention and deletion across two systems

Define separate policies for product rows, private staged artifacts, Temporal history, worker logs, replay fixtures, backups, and any exported history. Deleting a deal in SQL does not delete Temporal history. Terminating an execution does not erase it. Keeping all content out of history materially reduces this exposure, but opaque identifiers may still be linkable metadata.

The critical timing mismatch is current short SQL retention versus potentially long-lived/retried executions. A job cannot outlive its required accepted input without a defined outcome. Use a bounded execution horizon within existing retention for the pilot; if longer recovery is required, design protected internal receipts/artifact retention explicitly and document the storage change.

After deletion, an Activity that can no longer load admitted state must stop. Do not use historical Workflow input to recreate deleted SQL rows. Keep domain lifecycle reservations/tombstones and operation-generation checks. Restrict reset/manual replay because those actions can schedule fresh Activities against old logical operations.

### 9.6 AI-specific integrity

Temporal replay reuses a recorded result; it is not a fresh model evaluation. Actual Activity retry may issue a new, nondeterministic model call. Pin model, dimensions, prompt/taxonomy/sample/policy versions, request fingerprint, and any provider profile needed to judge compatibility. A newer Worker must fail or route appropriately when it cannot satisfy the accepted profile.

Store only validated classification/embedding results. A malformed response is not retryable simply because it occurred in an Activity. Treat document/provider text as untrusted data, preserve parser bounds and prompt separation, and do not grant additional tools or network access while integrating orchestration.

## 10. Failure policy and timeouts

### 10.1 Defaults require deliberate replacement

Temporal Activities retry automatically by default, with exponential backoff and unlimited attempts unless bounded. Workflow Executions do not have the same default retry policy. Workflow Task replay/retry after worker interruption is also distinct from restarting a failed Workflow Execution. Do not translate all three into the same visible “attempt.” [Retry policies](https://docs.temporal.io/encyclopedia/retry-policies)

Start with no automatic whole-Workflow retry. Preserve each domain's business retry semantics, and use bounded Activity retry only for approved transient/infrastructure failures. The terminal-reconciliation path is needed even when failure recording itself cannot reach PostgreSQL.

### 10.2 Failure classification

| Condition | Proposed treatment | Reason |
| --- | --- | --- |
| Temporary network failure, provider 408/429/5xx | Bounded retry, respecting safe `Retry-After` handling | Plausibly transient; still has latency/cost envelope |
| Worker death or lost Activity acknowledgment | Reconcile SQL result first, then retry if admissible | Work may already have committed |
| SQL temporary connection/lock failure before commit | Bounded retry with uncertain-commit reconciliation | Avoid replaying a committed mutation |
| Another valid SQL claim is active | Retry later or wait within bounded orchestration budget | Must not steal authority or consume provider cost |
| Revision conflict | Product-terminal conflict requiring user reload/review | Retry cannot resolve stale submitted revision |
| Revoked access, deleted resource, invalid lifecycle | Stop/fence; map to current sanitized contract | New execution time does not restore authority |
| Profile/model/pipeline mismatch | Explicit incompatible-input outcome | Same dimensions alone do not make results reusable |
| Invalid bytes, unsupported format, oversized input | Reject before admission where knowable; otherwise typed terminal parse failure | Repeated execution does not fix input |
| Invalid provider schema/vector result, provider 401/403 | Existing bounded/nonretryable policy | Retry does not repair credentials or invalid output |
| Optional ingestion classification exhausts retries | Return failed classification record, continue ingestion publication | Required current enrichment contract |
| Deletion integrity failure | Retain blocked receipt and barrier, alert | Never conceal incomplete erasure behind success |

### 10.3 Timeout roles

Start-To-Close bounds one Activity attempt; Schedule-To-Close bounds its full queue/retry lifetime; Schedule-To-Start bounds queue wait and is nonretryable; Heartbeat Timeout detects missed Activity progress. Heartbeats can be throttled and carry resumable details, but those details are not a canonical result. [Rust Activity timeouts](https://docs.temporal.io/develop/rust/activities/timeouts)

For Quarry, fit these within the existing SQL lease rather than simply copying its duration into every field:

| Existing operation | Current budget | Initial migration constraint |
| --- | --- | --- |
| Whole document attempt | 570 s work / 600 s SQL lease | Inner work + cleanup + final mutation must fit valid authority; replacement waits for turnover |
| Notebook save attempt | 120 s work / 180 s SQL lease | Preserve explicit retry and revision behavior; do not extend accepted snapshot indefinitely |
| Template stage | 150 s work + 30 s lease padding and rounding allowance | Preserve stage attempt limits and current database-clock fence |
| Document classification request | 15 s/request, up to three attempts with bounded delays | Outer attempt covers existing retry envelope without multiplying it |
| Native preview/conversion | Existing converter-specific bounds/permits | Temporal timeout must not release native capacity while the actual process still runs |

Measure actual stage timings and lock/commit latency before selecting Temporal values. A five-second shutdown grace is not an Activity execution deadline. Avoid aggressive Schedule-To-Start timeouts that turn a recoverable backlog into product failure; queue-age alerts and capacity control are often the better first response.

### 10.4 Cancellation, termination, and reset

Cancellation is cooperative; Activities typically receive it through heartbeat processing. Termination stops Workflow execution without allowing Workflow cleanup, and reset starts a new execution from selected history. None rolls back already committed SQL or guarantees that external work ceased. [Rust cancellation and reset](https://docs.temporal.io/develop/rust/workflows/cancellation)

Keep route/subscription cleanup distinct from admitted server-work cancellation. In the first integration, preserve the existing behavior that disconnecting an upload/template client does not cancel saved jobs. Product cancellation would need its own explicit authorized API and state transition.

The runbook must say what to do if a user cancels before commit, during commit, or after commit: final SQL state decides whether publication happened. Never overwrite a committed success with a late cancellation/failure. A reset is an operator recovery action with audit and input/lifecycle revalidation, not a general “try again” button.

## 11. Concurrency, capacity, and performance

### 11.1 Keep admission separate from execution slots

There are at least five independent bounds: product admission count, retained input bytes, Worker Activity slots, provider rate/concurrency budget, and database/native-resource capacity. A limit on one does not imply a limit on the others.

Preserve current SQL capacity before dispatch. Keep payloads out of history. Keep existing semaphores in the shared services. When multiple workers eventually exist, per-process semaphores multiply; a default of two embedding requests in each of ten processes permits twenty requests. Distributed provider governance is a separate prerequisite for expansion, not a free Task Queue property.

### 11.2 Queue design

Use a small fixed set of queues, initially one pilot queue with matching registrations. Later, separate CPU/native parse work from AI provider work and publication only if measured resource isolation requires it. Queue names represent execution capabilities or domain ownership, not one queue per document, user, deal, or process.

A Task Queue is routing, not a security boundary or durable product slot. Workers polling the same queue need compatible registrations for the task kind they accept. If Workflow and Activity pollers intentionally differ, configure that explicitly and test it; arbitrary workers cannot share a queue and rely on type names for routing. [Task Queues](https://docs.temporal.io/task-queue)

Candidate names, not configuration added by this report: `quarry-template-enrichment`, later `quarry-document-processing` and `quarry-notebook-save`. Start with fixed slot counts close to current bounds. Do not introduce priority/fairness features into the critical path without a measured fairness problem and verified SDK/release support.

### 11.3 Fan-out and large inputs

Keep a finite number of in-flight embedding batches per operation. Prefer batches to one Activity per chunk. If a future corpus-wide re-embedding feature is requested, use a bounded parent coordinator and independently admitted document operations; do not schedule a million children at once or update live vector dimensions in place.

A parent must not release a product upload slot while its actual document/native work continues unnoticed. Conversely, waiting Workflows must not occupy native/parser permits. Retain permit ownership for actual blocking task/subprocess lifetime.

### 11.4 Measure rather than promise speed

Temporal adds task scheduling, history persistence, serialization, and network round trips. It can reduce wasted rework and operational recovery effort but does not make parsing, model inference, or a serialized SQL commit faster. Distinguish queue wait, Activity execution, provider time, staging I/O, and publication time.

Measure end-to-end upload/save time, scheduling latency, CPU/RSS, PostgreSQL connections/lock waits/WAL, provider calls/tokens, history size, and cost per successful operation. Compare fixed input sets against the existing worker. Keep cold starts and concurrent foreground API latency in the measurement. [Worker performance guide](https://docs.temporal.io/develop/worker-performance)

## 12. Public API and frontend compatibility

The recommended first integration changes no public routes. Keep document `202 {jobId, filename}`, existing status/SSE event names, notebook `statusUrl`/`eventsUrl`, template import `201`/retrieval status, and deletion receipt/polling behavior.

SQL remains the source for UI progress/terminal snapshots. A Temporal execution being Completed does not itself prove a note is Saved; a Workflow may deliberately complete with a typed business-failure result. Likewise, SQL may be committed before Temporal records Activity completion. Keep domain success semantics explicit.

Preserve camelCase fields, URL encoding, multipart limits, terminal replay, event sequencing, stream authorization/revocation, and the historical `sqliteCommitted`/deletion `sqlite` wire values. No raw Temporal history or SDK status enum should leak into existing DTOs.

The frontend and Tauri gateway must not need Temporal network access. Continue authenticating subscriptions and final results through Axum. Existing per-subscription SQL polling may remain; replacing it with a workflow-query poll per browser would add a dependency and potentially cost without improving product correctness.

If a future operator interface links an execution, expose only an opaque authorized reference to operators. Do not make the Temporal UI a product-user access mechanism. Server status logging can correlate SQL job ID, execution generation, Workflow/Run ID, stage, attempt, and sanitized outcome without changing customer contracts.

## 13. Deployment and version compatibility

### 13.1 Separate code compatibility from data compatibility

A deployment must preserve three contracts: replay-compatible orchestration, decodable input/result payloads, and ability to satisfy the SQL/domain pipeline profile. Replaying correctly does not prove an Activity still understands old native content or that a changed embedding model matches accepted work.

Use versioned input structs with defaults for additive fields, stable type names where old executions need them, pinned pipeline descriptors, and explicit unsupported-version outcomes. Keep old serialization/codec keys and artifact readers available through the chosen execution and retention horizon.

### 13.2 Deployment strategy under the writer lease

Temporal recommends Worker Versioning and replay tests for safe Workflow changes. Pinned executions remain on their deployment version; auto-upgrading executions need compatibility/patching discipline. The Rust worker guide shows versioned registration, although the general minimum-version table does not list Rust; verify the exact native API and target Service behavior in the spike. [Worker Versioning](https://docs.temporal.io/production-deployment/worker-deployments/worker-versioning), [safe deployments](https://docs.temporal.io/develop/safe-deployments)

Quarry cannot immediately use the usual multiple independently writing rainbow-deployment replicas. For the co-located pilot, use a controlled drain/stop/start deployment and replay-compatible code. If old/new Workflow Workers coexist, their effectful writing Activities must still share one legitimate writer owner or use a separately designed publication boundary. Version routing is not permission to open two canonical writer pools.

Keep replay fixtures for representative success, retry, optional-classification failure, cancellation, and interrupted-publication histories. Replaying histories must not invoke providers or mutate product data. The official Rust `WorkflowReplayer` is available for this purpose. [Rust replay API](https://docs.rs/temporalio-sdk/latest/temporalio_sdk/workflow_replayer/struct.WorkflowReplayer.html)

### 13.3 Rollback requirements

The old application must either understand the newly admitted work or avoid owning it. Persist scheduler ownership per operation. Stop new Temporal admissions first, drain/fence in-flight work, and reconcile committed results before enabling legacy claims. A feature toggle cannot safely transfer a live claim on its own.

Do not delete Temporal histories or roll back canonical SQL after a code rollback. Retain the worker code, codecs, staged artifact readers, and metadata needed to resolve admitted executions. Avoid making destructive schema reset the rollback procedure.

## 14. Hosting, development, and disaster recovery

### 14.1 Hosting choice

| Model | Benefits | Obligations / limitations | Quarry assessment |
| --- | --- | --- | --- |
| Temporal Cloud with long-lived Workers | Managed Service; lower server operations burden | Service fees, network dependency, region/security review, Workers still need compute | Preferred production evaluation if policy permits |
| Self-hosted Temporal Service | Infrastructure/data placement control; open-source server | Persistence/visibility stores, upgrades, backups, TLS/auth, HA, metrics, capacity and incident response | Viable only with named operational ownership |
| Local CLI development server | Fast disposable development, no Docker requirement | Not evidence of production durability/HA | Use for isolated pilot tests |
| Serverless Workers | Managed invocation/scaling integration on supported compute | Current provider/release limitations; native-tool packaging and cold-start constraints | Defer for Quarry's first native-processing pilot |

Traditional Workers execute in our computing environment. Current Serverless Workers are a separate feature: AWS Lambda and GCP Cloud Run support are Public Preview, and AgentCore Runtime is Pre-release. They require Worker Versioning and provider configuration. Do not assume Cloud includes hosted execution of Quarry's parsers or its native toolchain. [Serverless Workers](https://docs.temporal.io/serverless-workers)

### 14.2 Self-hosted details

Temporal operates Frontend, History, Matching, and internal Worker service roles backed by persistence/visibility storage. PostgreSQL can support Temporal persistence and modern visibility; Elasticsearch is not a mandatory dependency for every SQL-backed deployment. Verify the selected Server/database compatibility matrix rather than assuming Quarry's Postgres.app 18 instance has been certified by Temporal. [Temporal persistence](https://docs.temporal.io/temporal-service/persistence), [visibility setup](https://docs.temporal.io/self-hosted-guide/visibility)

Give Temporal separate databases/roles and its own schema migrations, backups, resource limits, and reset procedures. Never put Temporal's tables in Quarry's guarded reset scope or make Quarry startup own Temporal schema upgrades. Sharing physical PostgreSQL hardware may be economical for development, but shares failure, storage, and I/O contention. It does not create cross-system atomic transactions.

Production operation needs multiple failure domains as appropriate, server/storage monitoring, controlled upgrades, credential rotation, tested restore, and capacity for history growth and visibility. Kubernetes is one option, not a product prerequisite. The CLI dev server's SQLite is unrelated to retired Quarry SQLite storage. [Production checklist](https://docs.temporal.io/self-hosted-guide/production-checklist)

### 14.3 Local development

The documented quickstart uses `temporal server start-dev` on gRPC port 7233 and UI port 8233. By default its database is in memory. For restart testing, explicitly choose persistent dev-server storage using the CLI's supported `--db-filename` option and an isolated scratch path. Pin the CLI version used in tests. [Rust quickstart](https://docs.temporal.io/develop/rust/quickstart), [CLI server reference](https://docs.temporal.io/cli/command-reference/server)

These commands were researched, not run. Do not modify the default `./quarry web` or `./quarry desktop` launcher for a discovery task. A future implementation should document the additional dependency, port conflicts, startup ordering, readiness, shutdown, and how to avoid pointing tests at development/production Namespaces. Tests must continue using a separate `_test` PostgreSQL database and isolated schemas.

The initial co-located Worker stops when the local Axum process exits. Temporal preserves orchestration but no work executes without a polling Worker and access to the required accepted input/providers/native tools. An offline laptop is not an always-on worker deployment.

Implementation configuration should remain small and server-only:

| Setting or identity | Proposed treatment |
| --- | --- |
| Service address and Namespace | Explicit per environment; validate together and reject accidental production/test mixing |
| API key or mTLS identity | Secret/redacted server configuration; validate complete authentication groups; never reuse product bearer sessions |
| Task Queue and Worker build identity | Fixed names and build metadata owned by backend registration/deployment, not caller-controlled request fields |
| Scheduler selection | Explicit domain cutover control with durable per-operation ownership; no silent legacy fallback |
| Execution/retry bounds | Domain policy aligned with existing leases and retention; avoid a public configuration knob for every SDK option |

Those are design categories, not new environment variables added by this report. Bootstrap should expose useful dependency/worker health without making ordinary SQL-backed reads require a live Temporal request. Separate process liveness, API readiness, and background-processing readiness; a process that serves reads but has no functioning dispatcher/poller must be visible operationally. If Temporal is selected for a domain but absent or misconfigured, fail explicitly according to the chosen startup/admission policy rather than silently reverting ownership.

### 14.4 Failure domains and DR

Plan independently for Temporal outage, application Worker outage, PostgreSQL outage, provider outage, and native-tool failure. SQL reads/status can remain available when Temporal is unavailable; new admissions follow bounded backlog policy. A PostgreSQL writer-lease loss must stop/fail writes closed even if Temporal still assigns Activities.

Restoring only PostgreSQL or only Temporal can leave the other system ahead. Every Activity must reconcile accepted-operation existence, execution generation, lifecycle reservation, and committed result before effects. A restored old Workflow must not recreate a deal deleted in newer SQL state; restored old SQL must not accept an execution generation from a future history without an explicit recovery decision.

Define recovery point/time objectives, restoration order, dispatch quarantine, staged-artifact restore, codec-key restore, and reconciliation before re-enabling Workers. Restore tests must cover both “SQL ahead” and “Temporal ahead.” A Cloud Service SLA does not include Quarry's Workers, providers, database, or end-to-end processing promise. Validate contractual Cloud availability/HA requirements separately. [Cloud availability](https://docs.temporal.io/cloud/slo)

## 15. Costs and economic evaluation

### 15.1 Current published pricing snapshot

The public pricing page currently advertises no base monthly fee for Pay-As-You-Go, starting at **$50 per million Actions**, **$0.042/GB-hour active storage**, **$0.00105/GB-hour retained storage**, and Developer support at **10% of usage**. The published Business support floor is the greater of $500/month or 10% of usage, with allocations and volume pricing. These are a November 19 research snapshot, not a quote. [Pricing page](https://temporal.io/pricing)

Plan details, allocations, progressive tiers, HA/capacity options, and negotiated commitments matter. Confirm the intended plan and metering before purchase. Do not reuse an old assumption that every account has a fixed $100 monthly minimum. [Detailed pricing](https://docs.temporal.io/cloud/pricing)

### 15.2 Cost model

Use:

```text
Temporal consumption = billable Actions + active GB-hours + retained GB-hours
Total operating cost = consumption + support/plan charges + optional features
                     + Worker compute/native tooling + network/storage
                     + unchanged provider spend + engineering/on-call
```

Action count is not equal to history-event count. Starts, Activity starts/retries, transmitted heartbeats, messages, Queries, timers, and some control/feature operations can be billable. Replay itself does not create billable Actions. Measure the exact plan/workload rather than applying a generic “five events per step” rule. [Action definitions](https://docs.temporal.io/evaluate/cloud/actions)

Illustrative sensitivity calculation, **assumed Action counts, not measured Quarry usage**:

| Operations/month | Assumed Actions/operation | Total Actions | Action charge at $50/million |
| --- | --- | --- | --- |
| 10,000 | 10 | 100,000 | $5 |
| 100,000 | 20 | 2,000,000 | $100 |
| 1,000,000 | 30 | 30,000,000 | $1,500 |

This table excludes storage, support, allocations/discounts, retries outside the assumption, capacity options, and Worker/provider costs. At the published Developer rate, a $100 usage subtotal would add $10 support; higher-tier minimums/allocations make that simple example inapplicable without adjustment.

Storage arithmetic matters: a continuously retained 1 GB for a 720-hour illustrative month costs $0.756 at the listed retained rate; a continuously active 1 GB costs $30.24. Those figures assume constant occupancy and ignore allocations. Short small-reference workflows are very different from indefinitely open workflows containing large content.

### 15.3 Quarry-specific cost drivers

Measure provider attempts per successful document first. Repeating an expensive parse/model call after an uncertain result may matter more than the orchestration Action charge. A coarse Activity does not remove that repetition. Durable staged outputs can reduce repeat work, but add staging storage/I/O and cleanup obligations.

Frequent heartbeats, per-chunk Activities, workflow-query polling for UI, one-second durable timers, parent/child proliferation, and long retention can increase usage. Heartbeat at a rate suited to failure detection and native-task behavior; use small details and account for SDK throttling. Do not heartbeat every streamed token.

Self-hosting has no Temporal Cloud usage invoice, but includes server databases, replicas, storage/backups, upgrades, security, and on-call time. The server and Rust SDK repositories use MIT licenses; perform the normal transitive dependency/license/security review before adoption. This is an engineering observation, not legal advice or a substitute for a commercial agreement review. [Server license](https://github.com/temporalio/temporal/blob/main/LICENSE), [SDK repository](https://github.com/temporalio/sdk-rust)

### 15.4 Measurements needed before committing

Collect monthly operation mix, input/page/chunk distributions, provider tokens/costs, retry frequency, typical/worst execution time, concurrency bursts, operator recovery time, expected history retention, regions, and hosting requirements. The repository does not provide production workload or billing evidence sufficient to estimate a credible monthly total.

Pilot output should include cost per successful operation, Actions and history bytes by operation type, provider call amplification under injected failures, Worker CPU/RSS, and a comparison of engineering/operations effort with retaining the SQL workers.

## 16. Alternatives and adoption boundaries

| Approach | Advantages in this project | Tradeoff | When to choose |
| --- | --- | --- | --- |
| Retain existing SQL workers | Fewest runtime dependencies; established product transactions and tests | Maintain claim/retry/recovery/deploy logic ourselves | Current scale and operational burden remain acceptable |
| Improve only existing lifecycle/observability | Small direct changes can address specific pain | Does not supply a durable Workflow history or general orchestration | Main problem is diagnostics or shutdown consistency |
| Adopt a simpler job queue/executor | May suit single-step background work | Product state, multistep checkpointing, and failure policy still need design | Actual need is dispatch/retry rather than multistep execution |
| Temporal Standalone Activities | Durable single-job execution using the same official SDK | Less benefit for multistage orchestration | One coarse operation is the intended durable boundary |
| Temporal Workflows | Explicit durable multistep execution and inspection | Replay/versioning discipline, integration bridge, additional service dependency | Multiple stages/retries/recovery are becoming material product complexity |

This table is an architectural comparison, not an evaluation of unresearched third-party queue products. Benchmarking named alternatives would be a separate study.

Avoid a permanent hybrid where Temporal and SQL independently decide every retry, timeout, and terminal transition. During migration keep the necessary duplicate safety checks, but identify orchestration code to retire once parity is proven. Keep SQL integrity/authorization checks permanently; retiring them would not be simplification.

Do not expand this work into a graph-store reintroduction, object-storage migration, provider rewrite, vector-dimension change, all-service event bus, or general distributed application redesign. None is necessary to evaluate Temporal.

## 17. Open decisions and final assessment

Before implementation, resolve:

1. Is the primary goal lower recovery complexity, independent worker scale, scheduled work, or durable multistep features? The first pilot should measure that goal directly.
2. Is Temporal Cloud permitted for the expected data region, metadata exposure, credential model, availability, and commercial terms?
3. Does the pilot use native Workflows with existing stage Activities, or is a Standalone Activity sufficient for its chosen boundary?
4. What durable execution-generation/scheduler metadata is required in template processing rows?
5. How are temporal-owned nonterminal SQL jobs reconciled after Workflow failure/termination?
6. What exact retry budget remains internal, and what moves to Temporal?
7. What maximum execution/dispatch horizon fits current accepted-input retention?
8. What CPU/RSS/provider/latency/cost thresholds constitute a successful pilot?
9. Who owns incident response, credential rotation, history retention, reset permissions, and restore testing?
10. If independent Workers are essential immediately, which separately scoped writer/publication/lifecycle redesign is approved?

The best next implementation is a **Rust-native template-enrichment pilot, co-located with the current writer, using durable SQL dispatch intent, small reference payloads, existing fenced stage publication, and unchanged public status contracts**. The [companion validation plan](temporal-workers-validation-plan.md) defines the experiments and acceptance gates that would make that decision reviewable.

Architecture impact of this research: none — this is a discovery proposal describing current behavior and possible future integration. It does not change Quarry's runtime, schema, routes, configuration, or canonical architecture.
