# Temporal worker pilot: validation and delivery plan

Research date: November 19, 2026. Status: proposed experiments and acceptance criteria, not an implementation or a report of executed tests.

Read the [main assessment](temporal-workers-research.md) for the recommendation and [source register](temporal-workers-sources.md) for evidence. This plan is deliberately specific enough to review before starting an implementation. It does not authorize deployment, provider calls, schema resets, cloud account changes, or removal of Quarry's writer controls.

## 1. Pilot scope and decision

Evaluate the official Rust SDK with template classification and embedding as the first existing product pipeline. Run the Temporal Worker in the current Axum process so it can share constructed services and the legitimate retained PostgreSQL writer client. Preserve the classified-import transaction, authenticated-user scoping, current retry policy, and retrieval-status contract.

There are two independent outcomes:

- **Technical viability:** the SDK can build/run/replay in Quarry's supported backend environment, and the integration preserves current contracts under failure.
- **Adoption value:** the resulting implementation reduces real recovery/operations burden enough to justify the extra service, integration, cost, and deployment discipline.

Passing the first is necessary but not sufficient for broad adoption.

## 2. Non-goals

Do not move work into React/Tauri, redesign the frontend, change public job DTOs, migrate canonical storage to Temporal/S3, remove PostgreSQL fencing, distribute canonical writers, add organization tenancy, implement SharePoint sync, or convert all Tokio tasks.

Do not change notebook retry behavior or the ingestion classification failure contract merely to fit Temporal defaults. Do not implement speculative generic registries, event buses, workflow DSLs, or shared activity abstractions before a second concrete use needs them.

## 3. Proposed delivery backlog

All paths named as additions below are proposals. Inspect the live tree and nearest instructions again before coding.

| Step | Deliverable | Acceptance criteria | Decision after step |
| --- | --- | --- | --- |
| A | Disposable SDK compatibility spike | Pinned official crate set builds; native Activity/Workflow runs; worker death/restart and history replay demonstrated; credentials/content absent from history/logs | Stop or proceed based on SDK/platform feasibility |
| B | Domain boundary design | Document exactly which existing stage operations are reused, where execution generation/scheduler ownership live, and how SQL lease/Temporal retry interact | Review actual integration scope before schema/code work |
| C | Durable admission/dispatch bridge | Same transaction binds input/scheduler/generation; restart-safe deterministic dispatch; bounded backlog; duplicate/uncertain start handling | No provider work until bridge failure tests pass |
| D | Template Activities and Workflow | Classification/embedding publish through current repositories; old claims excluded; outputs remain small references; public retrieval behavior unchanged | Validate product parity and recovery |
| E | Exceptional terminal reconciliation | Workflow failure/termination cannot strand slots/status; current generation and committed success protected | Enable controlled failure experiments |
| F | Operations and deployment | Stop/drain ownership, replay gate, metrics, alerts, credentials, queue/Namespace readiness, incident runbooks | Permit controlled staging pilot |
| G | Representative workload comparison | Baseline and Temporal measurements, retries/provider spend under injected faults, history/action usage, foreground API impact | Adopt, revise, or stop |
| H | Domain expansion decision | Document-specific artifact/retention/retry design approved separately | Do not infer notebook/deletion readiness from template success |

An implementation should produce small coherent changes along this order. A comprehensive discovery report is not a reason for a single repository-wide replacement PR.

## 4. Compatibility spike

### 4.1 Build and dependency checks

Use published native Rust SDK 1.2.0 as the researched baseline, then recheck current release notes before implementation. Pin compatible crates together. Confirm whether direct `futures`/`temporalio-workflow` dependencies are required by the exact macros in use. Avoid a moving Git branch dependency.

Inspect:

- Rust minimum, edition compatibility, supported backend host/target triples, and CI's actual toolchain.
- Tokio runtime construction and integration; do not nest a new runtime inside Axum request handling.
- Protobuf/compiler/native build requirements on a clean machine and CI.
- TLS/crypto provider compatibility, root certificates, HTTP/2/gRPC connectivity, proxy behavior, and connection backoff.
- Cargo feature/default dependency growth, release binary size, clean/incremental build time, and Worker memory overhead.
- Dependency licenses/security advisories and the exact lockfile diff.
- Whether any desired API is gated by `experimental`, especially tracing, external storage, and optional orchestration features.

Do not enable experimental support as a blanket response to a compiler error. Determine which optional feature requires it and whether the pilot needs that feature.

### 4.2 Small experiments

1. Run a harmless deterministic Workflow with one Activity and small synthetic references.
2. Kill the Worker during an Activity, restart it, and observe recovery with the same logical operation identity.
3. Lose the completion acknowledgment after a test database commit; verify repeat Activity execution reuses the result.
4. Export a synthetic history and replay it against unchanged code, a safe additive change, and a deliberately incompatible command-order change.
5. Test cancellation delivery and cleanup with the exact Rust APIs, including a non-cooperative blocking task.
6. If evaluating Standalone Activities, repeat duplicate-start, worker-restart, retained-result, cancel, and terminal-failure tests with the same stable Activity identity.
7. Verify worker version registration and routing against the selected Service/CLI versions; do not assume all GA SDK features have the same minimum versions.

No paid provider calls or real document content are necessary for these experiments. Use fake providers and synthetic inputs. Never download real user histories into fixtures.

### 4.3 Rust testing uncertainty

The official SDK documents direct Activity testing, local Workflow environments, and `WorkflowReplayer`. Prove these against the pinned crate/features. Do not assume Go/Python examples imply identical Rust APIs or automatic time skipping. If native time skipping is unavailable for the selected release, use short deterministic test policies or a supported test environment, and state that limitation.

## 5. Required failure-injection matrix

“Retry” below always means the same immutable logical input, unless the row explicitly refers to a user-requested new operation. Inject failures with controlled barriers at the actual boundary; sleeping and hoping for a race is not sufficient evidence.

### 5.1 Admission, dispatch, and ownership

| Case | Injected condition | Required assertion |
| --- | --- | --- |
| D01 | Invalid request shape or unauthorized actor | Reject before job admission, Temporal start, or provider work |
| D02 | Product queue/byte capacity exhausted | Existing error/status semantics; no execution admitted outside SQL capacity |
| D03 | Crash before admission commit | No durable job, no stranded slot, no runnable orphan execution |
| D04 | Crash after SQL acceptance but before dispatch | Restart scan starts the exact admitted generation |
| D05 | Temporal start accepted but response lost | Same deterministic start reuses the execution; no second logical operation |
| D06 | Duplicate dispatchers race | Only matching input/generation accepted; any duplicate start is harmless |
| D07 | Dispatcher crashes before recording acknowledgment | Subsequent scan repairs acknowledgment without redoing product work |
| D08 | Temporal unavailable for a bounded interval | SQL acceptance remains bounded; backlog visible; service recovery dispatches eligible input |
| D09 | Outage exceeds allowed dispatch horizon | Defined guarded failure/blocked behavior; retention and slot cleanup remain safe |
| D10 | Conflicting payload for same execution ID | Integrity error; no random replacement ID and no provider call |
| D11 | Legacy worker scans Temporal-owned job | Cannot claim it |
| D12 | Temporal Activity sees legacy-owned job | Cannot process or transfer ownership implicitly |
| D13 | Ordinary exact operation replay | Same job/result, no new capacity or execution generation |
| D14 | Explicit user retry of failed operation | Intended new execution generation, same accepted snapshot/profile, old execution fenced |
| D15 | Old delayed dispatch after manual retry | Cannot start effective work for superseded generation |
| D16 | Accepted row deleted before start | Safe terminal reconciliation; no recreated input/resource |

### 5.2 Activity and database publication

| Case | Injected condition | Required assertion |
| --- | --- | --- |
| P01 | Worker killed before effect begins | Retry obtains valid publication authority before protected work |
| P02 | Two physical attempts overlap after timeout | Only current SQL token/generation can publish |
| P03 | Temporal retry arrives while old SQL lease is live | Wait/retry-later; no claim theft, byte load/provider spend, or false terminal failure |
| P04 | Lease expires during provider work | Result cannot publish under expired token |
| P05 | Lease expires during SQL row-lock wait | Final database-clock predicate rejects publication |
| P06 | Failure after writing some chunk/vector rows | Entire canonical transaction rolls back |
| P07 | Deferred constraint fails at commit | Native/canonical/search/job state all remain unchanged |
| P08 | SQL commit succeeds; completion response lost | Retry returns durable committed result; no repeated providers/mutation |
| P09 | Database connection lost around COMMIT | Reconcile operation/result before deciding to repeat |
| P10 | Writer session lost while Temporal remains healthy | Writes fail closed; Worker cannot bypass lease ownership |
| P11 | Old process reaches write after legitimate writer takeover | Writer-generation fence rejects it |
| P12 | Terminal success and late failure/cancel race | Success remains committed; late transition cannot overwrite it |
| P13 | Workflow fails before failure-recording Activity runs | Bounded reconciliation updates only current nonterminal SQL work |
| P14 | Failure-recording Activity itself cannot access SQL | Durable outstanding state remains visible and is repaired after recovery |
| P15 | Workflow returns a business-failed result normally | UI/product status reflects SQL failure; Temporal Completed is not mapped to Saved/Ready |
| P16 | Product terminal row pruned before late completion | Defined safe close/missing-reference behavior; no historical resurrection |

### 5.3 Template pilot

| Case | Injected condition | Required assertion |
| --- | --- | --- |
| T01 | Classification success, embedding failure | Classification/lexical result retained; embedding can retry independently |
| T02 | Classification SQL commit, Activity acknowledgment lost | Normalized metadata and lexical publication are reused |
| T03 | Only one embedding role produced | Neither partial pair nor ready status commits |
| T04 | Vector dimension/profile/input fingerprint mismatch | Whole pair publication rejected |
| T05 | Template changes while embedding runs | Old fingerprint cannot become current/ready |
| T06 | Template deleted while Activity runs | No recreation; authorized retrieval remains absent |
| T07 | Stale stage token records success/failure after replacement | Current successor state unaffected |
| T08 | Provider unconfigured/permanent failure | Explicit existing error behavior; finite attempts and sanitized codes |
| T09 | Missing/oversized preview for classification | Explicit failure; no hidden text-only downgrade |
| T10 | Classified batch fails preparation of one slide | Entire import transaction remains uncommitted; no enrichment of unsaved slides |
| T11 | HTTP request disconnects after import commit | Accepted enrichment continues and is discoverable after restart |
| T12 | Manual retry resets only the failed stage | Existing policy, stable classification result where appropriate, no duplicate active generation |
| T13 | Unclassified import | No automatic provider activity or fabricated vectors |
| T14 | Cross-user ID supplied | Rejected under live user ownership; no retired app-registry assumption |

### 5.4 Document expansion gate

These tests become mandatory if documents are migrated; template-pilot success does not cover them.

| Case | Injected condition | Required assertion |
| --- | --- | --- |
| I01 | Same bytes concurrently uploaded in one deal | Current winning identity/replay behavior; no duplicate document |
| I02 | Same bytes uploaded in different deals | Different deal-scoped content addresses and ownership |
| I03 | Image interpretation checkpointed, then Worker dies | Same accepted text reused; no unnecessary image model call |
| I04 | Provider result uncertain before checkpoint | Repetition allowed only as documented; cost/attempt count visible |
| I05 | Embedding success, classification exhausts retries | Document and failed classification publish together |
| I06 | Classification success, embedding failure | No canonical partial document; retry follows current semantics |
| I07 | Classification disabled or sample empty | Correct disabled/local insufficient-information result; no unwanted provider call |
| I08 | Existing committed document replayed | Same result/classification retained; no automatic reclassification |
| I09 | Corrupt parsed/staged artifact or wrong content hash | Reject before publication; never trust a reference alone |
| I10 | Synchronous request disconnected | Retain request-owned semantics; no implicit background promotion |
| I11 | Explicit async promotion with live sync attempt | Preserve live token/lease and wait for permitted turnover |
| I12 | Large file/chunk count near limits | Byte, memory, batch, and response limits remain bounded |
| I13 | Membership revoked or deal deletion accepted mid-provider | Publication rejected under current state |
| I14 | Late malformed/provider error contains content | Sanitized error only; no content/key leakage into history/logs |
| I15 | Reclassification stale generation | Reject before model call, and retain final CAS protection |

### 5.5 Notebook expansion gate

| Case | Injected condition | Required assertion |
| --- | --- | --- |
| N01 | Lost create/save admission response | Same operation ID resolves same job and immutable input |
| N02 | Same operation ID with different content | Conflict before new execution/provider work |
| N03 | User edits while accepted save runs | Save submitted snapshot only; newer buffer remains unsaved |
| N04 | Expected revision becomes stale | No automatic rebase; prior canonical content/search remain intact |
| N05 | Pipeline configuration changes | Pinned fingerprint enforced; no silent new-model interpretation |
| N06 | Failure during final search/native transaction | No saved revision/native-only success; slot/result consistent |
| N07 | Metadata/folder-only change | Reuse only under exact permitted fingerprint; correct new revision |
| N08 | Empty Markdown | Explicit zero-chunk complete artifact without provider call |
| N09 | Explicit retry after retryable failure | Same snapshot/revision and correct visible attempt/backoff behavior |
| N10 | Attempt limit reached or conflict | No hidden unlimited Temporal retries |
| N11 | Note/notebook/folder deleted while save pending | Cascades/fences/slot release remain atomic and no resurrection |
| N12 | SSE reconnect after completion | Existing job-attempt-sequence replay/dedup semantics and owner checks |

### 5.6 Deletion expansion gate

| Case | Injected condition | Required assertion |
| --- | --- | --- |
| X01 | Wrong actor or stale deal revision | No accepted deletion or cleanup execution |
| X02 | Receipt committed, dispatch lost | Deal remains hidden/fenced; cleanup resumes |
| X03 | Busy deal producer during drain | Bounded retry without blocking progress on other deletion jobs |
| X04 | Canonical purge transaction interrupted | Defined rollback/receipt checkpoint; no concealed partial success |
| X05 | Purge committed, acknowledgment lost | Repeated cleanup/verification safely converges |
| X06 | Verification fails | Blocked/retrying receipt and barrier remain; no false completed status |
| X07 | Worker attempts late document publication | Current lifecycle/claim fence rejects it |
| X08 | Workflow terminated | Receipt/barrier preserved; reconciliation/runbook available |
| X09 | Other deal/private notebook/company/template data present | Out-of-scope records preserved |
| X10 | Old execution reset after deletion complete | No recreation or reuse of deleted deal ID |
| X11 | Independent worker topology attempted | Process-local drain insufficiency detected; no claim of distributed safety without proof |

### 5.7 Payload, security, deployment, and restore

| Case | Injected condition | Required assertion |
| --- | --- | --- |
| S01 | Large source/snapshot/chunk/vector payload | Explicit reference path; normal Temporal payload budget preserved |
| S02 | Provider error with sensitive body/stack | Redacted/sanitized stored failure and telemetry |
| S03 | Expired user browser token after valid admission | Preserve domain's existing accepted-job semantics; no bearer token stored/replayed |
| S04 | Revoked current membership | Protected stage/publication/result access denied appropriately |
| S05 | Wrong Namespace/queue/credentials | Fail closed or report dependency failure; no cross-environment work |
| S06 | Credential/codec-key rotation | In-flight work and permitted retained histories remain readable under intended policy |
| S07 | Incompatible Workflow command change | Replay gate fails before rollout |
| S08 | Safe additive input change | Old accepted operations still decode and complete |
| S09 | Activity implementation changes profile behavior | Pinned input/profile cannot be silently reinterpreted |
| S10 | Legacy/Temporal cutover rolled back mid-attempt | Exactly one scheduler owner; old results fenced |
| S11 | Temporal restored behind PostgreSQL | Existing SQL commit reused; deleted resources not revived |
| S12 | PostgreSQL restored behind Temporal | Quarantine/reconciliation rather than blind execution against mismatched generations |
| S13 | Staged artifact missing after restore | Safe explicit outcome; no success with incomplete publication |
| S14 | Worker shutdown during blocking parse/conversion | Actual task/process lifetime retains capacity; no over-admission |
| S15 | Worker cache evicted/restarted | Deterministic replay succeeds without extra product effects |
| S16 | Temporal unavailable while browsing existing data | Read/status availability follows SQL/API behavior, not unnecessary Temporal dependency |

## 6. Observability plan

### 6.1 Correlation

Use structured sanitized logs with domain, SQL job/operation ID, execution generation, Workflow/Run ID, stage, database attempt identifier, and outcome code. Avoid filenames, document text, user email, provider bodies, prompts, keys, and local paths. Workflow replay-aware logging must not duplicate apparent business effects.

Keep bounded metric labels such as domain, stage, outcome, worker version, and environment. Do not label metrics with a user/deal/job ID. Define metrics in the application's naming convention; the names below are descriptions, not claims that these metrics already exist.

### 6.2 Dashboard coverage

| Dimension | Measurements | Why it matters |
| --- | --- | --- |
| Admission/dispatch | Accepted count, SQL slots/bytes used, oldest undispatched age, dispatch errors/latency | Shows the new handoff gap and bounded outage capacity |
| Temporal execution | Task backlog/age, schedule-to-start latency, executing slots, Workflow Task failures/nondeterminism, timeout/cancel/failure counts | Separates worker starvation from code/provider failure |
| Domain progress | End-to-end accepted-to-ready time, stage duration, active generation age, terminal outcomes | Preserves product meaning independently of Temporal status |
| Retry economics | Provider attempts/tokens per success, duplicate reconciliation count, claim contention, repeat preparation | Detects retry amplification and wasted paid work |
| Publication | Commit latency, lock waits, rollback/integrity failures, stale-token rejection, writer lease health | Confirms canonical safety and real bottlenecks |
| Resources | Worker CPU/RSS, native subprocesses, parser/provider permits, PostgreSQL pool usage | Prevents executor scale from exhausting dependencies |
| Cost/history | Metered Actions, history bytes/events, active/retained storage, external artifact bytes if added | Makes the usage model measurable |

### 6.3 Alerts

Set thresholds from baseline measurements and product recovery objectives. Candidate alerts: oldest undispatched job exceeds target; accepted-to-terminal latency breaches target; no healthy poller for a required queue; sustained nondeterminism; repeated current-generation lease rejection; writer ownership loss; SQL/Temporal terminal mismatch; capacity nearing exhaustion; provider attempt amplification; unexpected sensitive payload detection; and metered cost growth.

Do not alert on every expected retry. Alert on duration, exhaustion, integrity, loss of authority, or sustained error rate that requires an action. Every alert needs an owner and a runbook link before production.

## 7. Operational runbooks to implement

### 7.1 Accepted job is stuck

1. Read the authorized SQL job and its immutable generation, scheduler owner, stage, lease, and current result.
2. If committed, reconcile Temporal acknowledgment; do not replay providers.
3. If undispatched, inspect bounded dispatcher errors and credentials/connectivity.
4. If dispatched, inspect the exact Workflow/Run and required queue pollers, not a similarly named execution.
5. If waiting for a live SQL claim, verify actual lease deadline and predecessor; do not steal its token.
6. If incompatible code/profile or permanent failure, use the defined blocked/failed policy and product retry path.
7. If history/reset intervention is required, verify current lifecycle and immutable input first and audit the action.

### 7.2 Temporal outage

Keep SQL reads/status usable where independent. Admit only within the existing bounded capacity and agreed dispatch horizon. Do not dual-run or silently fail over Temporal-owned jobs to legacy workers. Recover connectivity, then reconcile deterministic starts and terminal state. Raise a product-visible dependency failure if the allowed horizon is exceeded.

### 7.3 PostgreSQL writer lease loss

Fail canonical writes closed. Stop new effectful work/dispatch according to the chosen lifecycle policy, retain admitted references, and avoid repeated providers that cannot publish. Restore one legitimate writer through the existing procedure, then reconcile before retry. Do not make Temporal health evidence of database write authority.

### 7.4 Provider outage or rate limit

Observe bounded retry policy and `Retry-After`, pause new expensive work where an explicit safe operational control exists, and keep committed data available. Distinguish optional document enrichment failure from required embedding/template failure. Avoid resetting every Workflow, which may replay paid work and amplify the outage.

### 7.5 Bad worker deployment

Stop/reroute new admissions as supported, retain previous compatible binaries/registrations, inspect replay failures, and deploy the corrected compatible code. In a single-writer pilot use controlled drain/stop/start. Do not spin up multiple writing application versions to mimic a normal rainbow deployment. Reset only the executions that need it after current-state validation.

### 7.6 Poison input or integrity failure

Keep a sanitized terminal/blocked outcome and original immutable operation binding. Prevent unlimited retries. Diagnose with synthetic reproduction or access-controlled tooling; do not export source documents/provider bodies into shared histories or fixtures. Do not mark failed integrity checks successful to unblock the queue.

### 7.7 Deal deletion while work runs

Preserve the SQL lifecycle barrier immediately. Request cooperative cancellation where supported, but rely on current database fences for publication safety. Complete/verify scoped SQL cleanup. Apply the separately documented history/log/artifact retention policy; do not certify erased Temporal content solely from SQL deletion success.

## 8. Rollout and rollback

### 8.1 Preparation

Choose an isolated environment/Namespace and fake providers. Capture baseline product tests and latency/resource measurements. Decide execution-generation schema, stable payload types, retry ownership, retention horizon, and terminal reconciliation before enabling real work.

For any future PostgreSQL schema change, use Quarry's then-current MVP policy and isolated tests. No reset is required or authorized by this discovery. If product-table recreation is selected for an implementation, keep it an explicit guarded operation, never startup recovery. Temporal databases are outside that operation.

### 8.2 Single ownership during cutover

Persist which scheduler owns each operation. For a small pilot, a drained domain cutover may be simpler than running multiple schedulers. If routing only new operations to Temporal, old legacy operations remain legacy until terminal. All row selectors and retries must respect ownership.

Never shadow-run paid classification or canonical writes. A shadow evaluation may use synthetic inputs, fake providers, read-only decisions, or recorded sanitized outputs, but must not duplicate product side effects.

### 8.3 Controlled pilot

Start with synthetic fixtures, then staging data permitted for the selected service, then an explicitly scoped production cohort if approved as part of deployment. Review all acceptance tests and compare metrics before increasing traffic. Keep the existing frontend/API behavior.

### 8.4 Rollback sequence

1. Stop assigning new operations to Temporal.
2. Leave existing operation ownership intact while current work drains or is explicitly fenced.
3. Reconcile canonical success and nonterminal accepted work.
4. Fence the old execution generation before any approved transfer back to a legacy scheduler.
5. Resume legacy admission only when its selectors cannot race effective Temporal Activities.
6. Retain histories, metadata, binaries/codecs, and artifact readers needed for unresolved work.
7. Verify slots, pending rows, stuck jobs, public status/SSE, and stale-attempt rejection.

Rollback is not canonical data rollback. A committed document/save remains committed, and a deletion barrier remains effective.

### 8.5 Removing superseded code

After parity and rollback confidence, remove the migrated domain's obsolete polling/retry scheduling and local coordinator paths. Keep repository integrity checks, authorization, admission limits, canonical checkpoints, and public job results. Document which layer now owns every timeout/retry/terminal transition. Do not leave two active supervisors “for safety.”

## 9. Performance and cost experiment design

Use the same synthetic workload and provider behavior for legacy and Temporal runs. Separate warm/cold starts and normal/fault cases. Record sample size, hardware, software versions, queue/slot settings, PostgreSQL pool settings, and confidence/variability rather than a single best run.

Representative template cases: one small slide, one image-heavy slide, a multi-slide classified batch, classifier timeout, embedding rate limit, worker restart between stages, and lost publication acknowledgment. For document expansion add PDF/DOCX/XLSX/PPTX/image, near-limit files, many chunks, empty text, malformed input, and concurrent foreground search/status traffic.

Report:

- p50/p95/p99 accepted-to-terminal latency where the sample size supports quantiles;
- per-stage queue wait, execution, provider, staging, and commit time;
- successful throughput at fixed resource/concurrency bounds;
- foreground API latency during native processing;
- peak RSS/CPU/native-process count and SQL connection/lock/WAL load;
- Action/history/storage use per operation and retry;
- provider calls/tokens/cost per successful result under normal and crash conditions;
- manual recovery steps and operator time;
- orchestration code actually retired versus new code and dependencies added.

Set pass/fail budgets before collecting results. No production throughput, latency, monthly spend, or staffing estimate is established by this research.

## 10. Implementation verification commands

These commands exist in Quarry's current documented workflow. They are **future implementation checks**, not tests run for this report. Run from the correct build root and refresh them from manifests/instructions when implementation begins.

For backend Rust changes, from `backend/`:

```sh
cargo fmt --all
cargo fmt --all -- --check
cargo check --locked --all-targets
cargo clippy --locked --all-targets -- -D warnings -D clippy::redundant_clone
QUARRY_TEST_DATABASE_URL=postgresql://localhost/Quarry_test cargo test --locked --all-targets
```

Use actual test-name filters for focused cases first. Backend tests have `autotests = false`; keep all tests/support under `backend/tests/`, wire them into the test module tree, and confirm compilation. Real vector tests need the separately provisioned extension in the `_test` database; never reset the development database or install/drop the shared extension during tests.

Inspect formatting diffs because the repository has unrelated uncommitted work. Do not broadly reformat it. Add architecture tests for any newly enforceable forbidden dependencies, and real order/failure tests for boundary behavior; source scans alone do not prove early authorization.

If public contracts change despite the recommended compatibility approach, verify web and desktop TypeScript/adapters, Tauri relay validation if affected, and Axum routes/DTOs/status/SSE. Apply the complete relevant repository gates rather than inventing a new root runner or a nonexistent lint script.

Temporal-specific test execution should be wired into the real manifest/CI only when implemented. There is no existing Quarry `test:temporal` or worker binary to run. Pin test Service/CLI versions; use isolated Namespaces and persistent scratch storage for restart tests; record and stop only processes/ports created by the test.

## 11. Adoption scorecard

| Gate | Minimum evidence before broader adoption |
| --- | --- |
| Contract parity | Existing public/API behavior and domain transaction invariants pass |
| Admission safety | Durable dispatch and scheduler-ownership race tests pass |
| Recovery | Kill/restart/lost-ack tests converge without duplicate canonical effects |
| Authorization | Early rejection plus current-state publication/result guards pass |
| Retry economics | Finite provider amplification and unchanged explicit business retry semantics |
| Payload/security | No sensitive content/credentials in history, failure details, logs, or attributes |
| Deployment | Replay checks, controlled single-writer upgrade, and rollback exercise pass |
| Operations | Named owners, dashboards, actionable alerts, credential and restore runbooks |
| Performance/cost | Agreed latency/resource/spend budgets measured against baseline |
| Simplicity | Useful old orchestration removed; SQL safety logic retained |

If any correctness/security gate fails, do not expand domains. If all safety gates pass but operational value is weak, retain the current workers and record why the pilot did not justify adoption.

## 12. Research-only verification record

This document defines future tests; it does not claim SDK compilation, a running Temporal Service, provider tests, PostgreSQL integration tests, restore drills, or benchmarks were performed. Research verification is limited to local source inspection, current primary-source browsing, document/link/structure checks, and the repository diff/status checks reported at handoff.

Architecture impact: none — proposed validation and rollout guidance only; no implemented architecture or operational behavior changed.
