# Quarry agent guide

**DO NOT OVERENGINEER. START WITH THE SIMPLEST CORRECT IMPLEMENTATION. LESS IS BETTER.**

This file governs the entire repository. Read it before changing code, then read the
project-local skill that matches the task and the relevant sections of
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

Quarry is a development-stage, multiplatform product with one shared React application,
a thin Tauri desktop boundary, and an Axum product API. The repository has active
uncommitted frontend work. Preserve it.

## Instruction and source-of-truth order

When instructions disagree, use this order:

1. The current user request.
2. The nearest `AGENTS.md` for the file being changed, if a nested one is added later.
3. This root `AGENTS.md`.
4. Current code, manifests, lockfiles, and tests.
5. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the maintained architecture narrative.
6. READMEs as historical context.
7. Files under `plans/` and `discovery/` as design inputs only.

Code is the final authority. The root README is a product overview; use
[`Getting Started.md`](Getting%20Started.md) for developer onboarding. Preserve the implemented
desktop API gateway; do not reintroduce the older “save command only” model.

## Mandatory simplicity rules — apply to every task

- **Start with the smallest change that fully satisfies the current request.** First identify
  the direct implementation using the existing flow, functions, clients and tables. Use it unless
  a concrete current requirement makes it insufficient.
- **Less code and fewer moving parts are better.** Prefer a local change and concrete types over
  new layers, services, traits, wrappers or reusable frameworks. Keep code readable; do not trade
  clarity or correctness for a lower line count.
- **Do not build for hypothetical future needs.** Do not add speculative caches, queues, workers,
  retries, checkpoints, fallback paths, configuration knobs, dependencies or generic abstractions.
  Add a mechanism only when explicitly requested or required for the current behavior to work.
- **Justify added complexity before implementing it.** Name the current requirement or concrete
  failure it addresses and why the direct implementation cannot handle it. If there is no such
  reason, leave it out. “Best practice,” “future-proofing,” and “production readiness” alone are
  not sufficient reasons. This is a reasoning requirement, not a new permission step.
- **Stay within scope.** A feature or storage change does not authorize an accompanying redesign,
  cleanup, optimization or platform. Skills and retained plans do not expand the user's request.
- **Preserve existing authorization, integrity and recovery guarantees.** Add safeguards needed
  for the changed behavior, but do not use hypothetical risk to justify unrelated infrastructure.
- **Detailed plans must still propose simple implementations.** Plan detail is not permission
  to add code, phases, options or infrastructure the requested behavior does not need.
- **Stop when the requested behavior works and the required checks pass.** Before handoff, review
  every new abstraction and mechanism; remove any without a current necessity. Include a brief
  simplicity check in the handoff naming what was reused and why any new mechanism was necessary.

## Start every task this way

1. Run `git status --short` from the repository root. Re-run it before handoff.
2. Identify the build roots and runtime boundaries the change touches.
3. Load the applicable project skill:
   - React, TypeScript, Vite, CSS, or browser UI:
     [`.agents/skills/react-vite-development/SKILL.md`](.agents/skills/react-vite-development/SKILL.md)
   - Axum, backend Rust, persistence, jobs, or server integrations:
     [`.agents/skills/axum-development/SKILL.md`](.agents/skills/axum-development/SKILL.md)
   - Verification for any code or documentation change:
     [`.agents/skills/code-verification/SKILL.md`](.agents/skills/code-verification/SKILL.md)
   - Multi-axis review after implementation, before merge, or when review is requested:
     [`.agents/skills/code-review-and-quality/SKILL.md`](.agents/skills/code-review-and-quality/SKILL.md)
4. Inspect the relevant manifest, lockfile, entrypoint, nearby implementation, and nearby tests.
5. State the simplest implementation path and the behavior/contracts that must remain stable.
6. Make the smallest coherent change and verify it in the affected build roots.
7. Before handoff, perform the mandatory architecture-impact check described below.

Do not assume an empty working tree. Existing tracked edits, deletions, and untracked files
belong to the user unless the task explicitly says otherwise. Never discard, overwrite, or
broadly reformat unrelated work.

## Repository map

| Path | Role | Build system |
| --- | --- | --- |
| `frontend/` | Shared React/Vite source for web and desktop UI | npm + `package-lock.json` |
| `frontend/src-tauri/` | Tauri 2 shell, native capabilities, desktop API relay | Cargo |
| `backend/` | Axum product API and Rust application core | Cargo |
| `docs/ARCHITECTURE.md` | Overall architecture and runtime boundaries | none |
| `plans/` | Tracked implementation plans retained as design inputs; not an authoritative product contract | none |

There is no root workspace manifest or root task runner. Run commands from the correct
build root. Pull-request CI lives in `.github/workflows/ci.yml`; its shared setup action selects
Node 24 and Rust 1.99.0. There is no deployment manifest, repository-owned container manifest, or ESLint/Prettier
configuration. Do not invent scripts that do not exist.

### Embedded templates

- Templates are scoped only to authenticated users; no app registry or app membership remains.
- Templates run only inside Axum through `domains/templates/slide_templates`, with native
  conversion, Chromium/CDP previews and shared durable PostgreSQL/pgvector storage: claim-fenced
  classification/lexical publication and typed subject/capability vector pairs. The browser and Tauri webview call only Axum. Quarry's hidden Vite route supplies
  the shared read-only SVG render surface.
- Bootstrap's main API assembly initializes one template engine for the facade, native routes
  and shutdown lifecycle; there is no alternate template backend or service selector.
- `app/schema.sql` owns the fresh PostgreSQL schema, extending the former SQLite marker-18 data model;
  `app/migrations.rs` initializes/validates version 8, checksums and catalog fingerprints.
  Bootstrap passes one bounded asynchronous `PostgresClient` pool to product and template
  repositories. The database is `Quarry`; tests require a separate `_test` database and isolated
  schemas. Old SQLite files and retired graph stores remain outside schema initialization; no import/fallback exists.
  The explicitly invoked `reset_postgres --confirm-reset` MVP utility recreates recognized SQL
  product objects atomically, refuses unrelated objects/active writers, and never runs at startup.
- Template provider keys belong in the ignored `backend/.env`; never place them in `VITE_*`,
  Tauri IPC payloads, or Axum request data.

## Non-negotiable architecture boundaries

### Shared frontend and platform selection

- `frontend/src/` is the only maintained React product tree.
- Web and desktop select `@quarry/router` and `@quarry/runtime` through matching Vite and
  TypeScript aliases. Keep `frontend/vite.config.ts`, `tsconfig.web.json`, and
  `tsconfig.desktop.json` aligned.
- Web uses `BrowserRouter`; desktop uses `HashRouter`. Product routes remain shared.
- Shared UI imports the stable `@quarry/runtime` contract. Raw `@tauri-apps/*` imports belong
  only in `frontend/src/platform/runtime.desktop.ts`.
- Raw `fetch` and `EventSource` usage belongs under `frontend/src/api/`.
- The web build uses `VITE_API_BASE_URL`. It is public, build-time browser configuration and
  must never contain a secret.
- The desktop Rust gateway uses `QUARRY_API_BASE_URL`. Do not substitute the web variable.

### Tauri remains a boundary, not a second backend

- Tauri owns validated IPC, native dialogs/files, local data-room authorization, and desktop
  HTTP/SSE transport to Axum.
- Product business rules, durable product state, AI orchestration, search, and persistence
  remain in the Axum service.
- Every command must validate the expected main window/origin and all caller-controlled input.
- Keep capabilities least-privileged and the CSP restrictive. Never add shell execution or
  broad filesystem access as a convenience.
- Preserve the existing API path, upload-size, PDF, MIME, canonical-path, and atomic-write checks.

### Axum dependency direction

The intended dependency flow is:

```text
main -> AppConfig -> bootstrap -> clients/repositories/services -> AppState
                                                     |
request -> router -> handler -> service -> repository/client
```

- `main.rs` loads ambient configuration and starts the server.
- `config.rs` parses and validates environment-derived configuration.
- `bootstrap.rs` owns migrations, external-client construction, repository construction, and
  service assembly.
- `AppState` contains cheap-to-clone service handles for handlers. It is not a service locator
  for repositories or configuration.
- Handlers extract and validate transport input, call one or more services, and map output.
- Services own use-case orchestration and typed service errors.
- Repositories own persistence/index operations and depend on narrow clients.
- Name domain data access modules `repository.rs` or a specific `*_repository.rs` (for
  example `search_repository.rs`). Keep feature table names, joins, scope policy and
  query composition in those repositories. The shared PostgreSQL `query/` module owns
  only reusable typed SQL building mechanisms; do not add feature-specific query layers there.
- Services and repositories must not import `AppState`, read ambient environment variables, or
  construct infrastructure clients. Current architecture tests cover lower-layer `AppState`
  imports and ambient configuration reads; preserve the full boundary and extend the tests when
  adding another enforceable forbidden-dependency pattern.

### API contract

- `/api/v1` is the client contract. `/api` is a temporary compatibility mount, not a target for
  new client code.
- The contract is handwritten across TypeScript, Tauri Rust, and Axum; there is no generated
  OpenAPI client. An endpoint change may require coordinated changes to:
  `contracts/quarryApi.ts`, the web adapter, the Tauri adapter and commands, Axum routes/DTOs,
  and adapter/route tests.
- Preserve camelCase JSON, URL encoding, status handling, multipart field names and limits,
  PDF response checks, and document-job SSE event names.
- Do not mistake transport validation for authorization. The server verifies bearer sessions and per-user ownership; organization tenancy and
  production identity lifecycle remain incomplete.

### Persistence and indexing

- **MVP PostgreSQL schema policy — effective 2026-11-15:** Quarry is currently at the MVP
  stage. When implementing PostgreSQL schema changes, it is okay to drop and recreate affected
  product tables and discard their existing MVP data. A request to implement a schema change
  authorizes this approach; do not require preserving migrations/backfills or ask the user to
  choose between migration and recreation unless they explicitly request data preservation.
  Use the guarded reset utility when recreating the full product schema. Keep recreation an
  explicit development operation, never automatic startup or failure-recovery behavior, and
  leave unrelated databases, SQLite files and retired graph stores alone. Revisit and replace this
  temporary policy with a data-preserving migration policy when the product matures.
- PostgreSQL is canonical for users, deals, logical files, immutable versions, blobs, notebooks
  and embedded templates/assets/previews/classification/embeddings. The dedicated database is `Quarry`.
- Documents own chunks, pgvector embeddings, GIN lexical metadata, original bytes, identities,
  activity and durable job results in PostgreSQL schema 8. One retained transaction publishes the
  complete document; accepted input/image checkpoints are separate from canonical commit.
  See `docs/ARCHITECTURE.md` for profiles, readiness, limits, attempts and recovery.
- Notebook native snapshots, active pgvector/GIN artifacts and terminal save jobs commit atomically;
  accepted snapshots never establish a saved revision. Preserve private owner scoping and 256/32 slots.
- Since schema 5, PostgreSQL with pgvector is the only canonical and search store for
  documents, notebooks and templates; no route, worker or startup step opens a graph connection, and
  the launcher needs no Docker. Template stages use opaque claim tokens and database-clock leases;
  a ready template has exactly its current subject and capability vectors (deferred pair check).
  The architecture suite rejects retired graph publication and projection paths. Never delete retained graph
  stores/volumes without separate authorization.
- Startup initializes an empty selected schema or validates schema 8, checksums, catalog/indexes,
  vector extension readiness and document/notebook/template complete-set invariants. It never drops data. Unknown
  nonempty layouts fail intact; there is no populated-schema upgrade, import or fallback. An MVP
  reset follows the dated MVP policy above and uses the guarded reset utility, never an automatic retry.
- One application writer lease is retained by the pool's dedicated session through router and
  detached-worker clones. Writes fail closed on ownership loss. Reads use ordinary pooled
  connections with no writer-session ping, ownership/generation check or explicit row lock,
  including at snapshot commit. Aggregate writes use resource row locks, conditional revisions,
  lease guards and constraints at READ COMMITTED; there is no schema-wide runtime transaction lock.
  Read aggregates use a repeatable-read snapshot. Keep helpers on the same transaction/connection.
  Document queue admissions and pruning share one `app_metadata` row to enforce queue limits
  and keep retry/replay decisions atomic with retention cleanup; other resource writes do not
  acquire that row. Typed resource locks, mutation RETURNING and
  database-clock deadlines are available in the query layer; read-only runners reject locking
  SELECT and mutations. The single application writer lease/generation fence remains; concurrent
  transactions do not establish support for multiple application instances.
- Template lexical search uses indexed Unicode 6.1 field frequencies and FTS5-compatible weighted
  BM25 in PostgreSQL. Preserve captured lexical parity fixtures, owner filters and stable ties;
  template semantic ranking is exact SQL cosine with the existing fusion/tie policy in Rust.
- `sqliteCommitted` and deletion phase `sqlite` are retained historical wire values meaning
  canonical PostgreSQL commit/cleanup. Do not rename them accidentally.
- Keep `QUARRY_EMBEDDING_DIMENSION` aligned with both document and notebook PostgreSQL vector columns. Template vectors use
  `OPENAI_SLIDE_EMBEDDING_DIMENSIONS` as an independently rendered `vector(T)` family. A configuration change does not resize existing indexes;
  do not add automatic drop/recreation or pad/truncate vectors. A requested dimension change needs
  a drained, explicitly scoped operation and a re-embedding plan for populated projections;
  inspect the schema and dimension checks in `backend/src/app/migrations.rs` before proceeding.
- Document jobs are durable SQL
  inputs/attempts/results; preview caches remain in memory. Query embeddings are not cached.
- See `docs/ARCHITECTURE.md` for server-only URL/pool configuration, isolated PostgreSQL
  tests and recovery behavior.

## Frontend development rules

- Use npm; do not mix npm, pnpm, Yarn, or Bun in `frontend/`.
- Preserve `package-lock.json` and avoid dependency or lockfile churn unless required.
- React and React DOM are currently pinned to a React 19 canary in the live working tree. Check
  `package.json` and the lockfile before using canary-only APIs. Preserve the uncommitted `.npmrc`
  unless the task explicitly changes dependency policy.
- Keep TypeScript strict. Avoid `any`, `@ts-ignore`, unexplained non-null assertions, and broad
  suppression comments.
- Keep state at the narrowest useful owner. Use effects for synchronization with external
  systems, not derived render state or ordinary event handling.
- Model loading, empty, error, disabled, stale/cancelled, retry, and success states for async UI.
- Reuse current primitives, CSS variables, Tailwind 4 conventions, and `components.json` aliases.
  Do not edit generated `dist` output or bypass semantic theme tokens with a parallel style system.
- Use reusable local shadcn components under `frontend/src/components/ui/` for standard controls
  and disclosures throughout feature/page code, including registry integrations. Add a missing
  component to that shared layer instead of composing primitive-library parts in a feature.
  Keep direct Radix, Base UI, and Ark UI imports inside `components/ui/`; the boundary check
  enforces this. Specialized shared wrappers may retain their underlying library behavior.
  Shared components own theme-aware styling, interaction states, accessibility, and motion;
  callers own feature state and requests. Preserve Quarry's existing colors, typography,
  spacing, radii, and motion tokens; do not import registry-wide theme defaults or resets.
- Preserve semantic HTML, accessible names, keyboard/focus behavior, reduced-motion behavior,
  and visible async feedback.
- Include purposeful motion when building or changing UI. Read
  [UI and motion architecture](docs/ARCHITECTURE.md#56-ui-and-styling-system), reuse the existing timing/easing tokens
  and shared controls, keep keyboard-triggered changes instant, and implement reduced-motion and
  interruption behavior in the same change. Preserve state, focus, and scroll rather than remounting
  content to replay an animation. Verify the animated and immediate paths before handoff.
- Put all runtime mock, demo, placeholder, and development-fixture product data under
  `frontend/src/fixtures/`, grouped by feature and split into clearly named fixture files. Pages,
  components, hooks, and `data/` modules must import fixtures explicitly rather than defining mock
  records inline. Keep domain types, mappers, and selectors in `frontend/src/data/`; do not mix
  them with deletable fixture records. Test-only values that are never shipped may remain local to
  one test, while shared test fixtures belong under `frontend/src/test/fixtures/`.
- Keep fixture and server-derived data visibly distinct; do not silently promote fixtures to
  authoritative data or duplicate a fixture as an error fallback. The runtime fixture tree should
  be removable during API integration so TypeScript/import failures identify every remaining
  product-fixture consumer.

### Frontend workflow and subscription pattern

Follow this pattern for ongoing frontend development and refactoring. Apply it to the feature
being changed, keep abstractions proportional to its complexity, and preserve unrelated work.

- Keep components focused on rendering, editable form state, and interaction/focus behavior.
  Move multi-step request orchestration into a feature-owned hook or lifecycle store. Give each
  workflow one owner for explicit progress stages, errors, retries, and completion. Use
  [`useDealSaveWorkflow.ts`](frontend/src/components/hub/sidebar/useDealSaveWorkflow.ts) and
  [`uploadWorkflow.ts`](frontend/src/components/data-room/uploadWorkflow.ts) as existing examples.
- Keep provider values stable for actions and store handles. Subscribe consumers to the specific
  state they render, using the existing
  [`useStoreSelector`](frontend/src/hooks/useStoreSelector.ts) where appropriate. Separate catalog,
  selected-document/composer, and save/stream state so typing and streamed tokens do not refresh
  unrelated navigation/history consumers. Preserve unchanged object and array references; add
  memoization at demonstrated parent-render boundaries rather than wrapping everything.
- Bound concurrent uploads and other fan-out work. Guard every asynchronous continuation against
  unmount, identity changes, and superseded attempts before starting follow-up work or publishing
  results. Invalidate stale callbacks and release owned subscriptions/timers on cleanup. Handle
  synchronous terminal replay before a subscription returns its cleanup function. Local cleanup
  must not be presented as cancellation of already-admitted server work.
- Prevent duplicate submissions synchronously. Retain committed resource IDs across partial
  failures, reconcile uncertain create responses before replaying them, and reuse immutable
  operation IDs and submitted content where the API supports idempotent retries. Keep newer edits
  distinct from the version being saved.
- For rich-document edit buffers, track edit versions and submitted/saved versions instead of
  serializing documents during rendering or unload checks. Preserve undo-to-saved detection,
  edits made during pending saves, retry snapshots, revision conflicts, and explicit reload
  confirmation. Follow the ownership split in
  [`NotebookProvider.tsx`](frontend/src/components/notebook/NotebookProvider.tsx),
  [`notebookSession.ts`](frontend/src/data/notebook/notebookSession.ts), and
  [`notebookPersistence.ts`](frontend/src/data/notebook/notebookPersistence.ts).
- Choose lazy boundaries from measured application imports and loading costs. Measure the entry
  and its complete static import graph for both targets; keep deferred editors/viewers out of
  eager startup. Preserve explicit manual-chunk ownership so shared dependencies do not pull
  deferred features into startup. Do not relax budgets or merely redistribute eager code to make
  the entry file appear smaller.
- Add focused regression coverage for the lifecycle and state contracts being changed, including
  relevant late responses, stale attempts, cleanup, concurrency, duplicate prevention, and
  partial-failure recovery. Verify subscription isolation and loading costs with reproducible
  evidence. Preserve accessible feedback, focus, motion, routes, API contracts, and both runtime
  targets, then follow the verification and architecture-impact gates below.

## Backend development rules

- Before handoff, review added or touched `.clone()`, `.cloned()`, `.to_owned()` and `.to_vec()`
  calls through their consumers. Move owned data when its current owner is finished with it;
  borrow for read-only use. Check vectors, file bytes, JSON, chunk batches and sort comparisons
  for repeated deep copies. Preserve cheap `Arc`/pool/client handle clones and copies required for
  independent owned outputs or asynchronous task lifetimes. Do not add lifetime plumbing or new
  wrappers merely to remove a clone; explain any material copy retained in a changed hot path.
  Run the backend Clippy gate below with `clippy::redundant_clone`; passing it does not replace
  this ownership review.
- Confirm versions in `backend/Cargo.toml` and `Cargo.lock`; this project uses Axum 0.8 APIs.
- Keep all backend Rust tests and test-only support code under `backend/tests/`, including
  mock constructors, fixture types, helper functions, and test-only inherent implementations.
  Unit suites mirror `backend/src/` under `tests/unit/`; cross-module suites and shared support
  live under `tests/integration/`. Source files may retain only test-gated `#[path = "..."]`
  module declarations pointing into `backend/tests/`. Do not inline test bodies or helpers in
  `backend/src/`, widen production visibility for tests, or enable unused helpers in production.
  Because `autotests = false`, wire every test/support module into the crate's test-only module
  tree and verify it is compiled; the architecture suite enforces this separation.
- Before adding, moving, or reviewing a backend check, apply the
  [validation and authorization ownership](docs/ARCHITECTURE.md#82-module-responsibilities).
  State the loaded-state or lifecycle reason for any check kept later; a business-logic label
  alone is not a reason to delay a caller-only check.
- Keep handlers thin and body-consuming extractors last. Check every client-controlled path,
  query, header, JSON, and multipart value at the HTTP handler boundary before invoking product
  work. Put request-validation functions in the feature's `validate.rs`, alongside `handler.rs`,
  and declare the module in the feature's `mod.rs`. Do not create a `handler/` directory just to
  hold validation, and do not use `handler/validate.rs`, `validation.rs`, or a generic `file.rs`.
  Handlers must call these validation functions directly before invoking services. The sibling
  file still belongs to the HTTP handler layer; services, repositories, models and adapters must
  not call or import request-validation helpers. Keep shared HTTP-independent parsers and
  state-dependent integrity/authorization checks in their existing owning layers.
  Multipart extraction and streaming size limits may live in a handler-owned `upload.rs`.
  Models hold data; services and adapters must not own request-shape validation or HTTP errors.
- Authenticate and authorize requests at the HTTP boundary before protected product work.
  Shared authentication middleware may enforce common header/session/path policy; handlers own
  resource checks derived from request bodies. Use the verified actor, never a caller-supplied
  identity, and delegate state lookup through service/policy interfaces rather than repositories.
- Move checks that can safely reject a request early into that boundary. Keep checks that require
  loaded state or must protect an operation at its point of use: atomic transaction permissions,
  ownership/current-version constraints, canonical filesystem containment, persisted/upstream
  content integrity, worker and stream revocation, and final result authorization. Do not remove
  these safeguards in favor of a stale preflight. Pure shared parsers may support both boundary
  validation and those integrity checks, but must not depend on HTTP types or errors.
- Use `ServiceError` for use-case failures, `RepositoryError` for persistence failures, and
  `AppError` only at the HTTP boundary. Log internal context and return sanitized client messages.
- Never hold a blocking filesystem, Office, or CPU-heavy operation on a Tokio worker.
  Follow existing client/service offloading patterns.
- Do not write ad hoc SQL in handlers/services. Use bound parameters through the owned PostgreSQL query modules/client,
  and preserve transaction and file-version invariants when changing persistence.
- Update migration tests and `docs/ARCHITECTURE.md` for schema or graph changes. Do
  not edit local PostgreSQL test schemas, ignored `backend/data/`, or `.env` files as implementation
  shortcuts.
- Optional OpenAI and WM AI capabilities must fail explicitly when invoked but unconfigured;
  partial WM AI configuration must fail startup validation. Never move provider keys into
  frontend code or logs.
- The Rust SharePoint client under `backend/src/adapters/sharepoint/` is isolated and
  is not currently wired into product bootstrap. Do not imply the frontend SharePoint modal is a
  completed integration.

## Verification matrix

Start with the narrowest relevant check, then run the applicable broader gate. The detailed
decision tree is in the code-verification skill.

Before handing off Rust changes, run `cargo fmt --all` from each affected Rust build root
(`backend/` or `frontend/src-tauri/`), then verify with `cargo fmt --all -- --check`. Inspect
the formatting diff and keep unrelated user work untouched.

### Shared React/Vite (`frontend/`)

```sh
npm test -- tests/path/to/file.test.ts
npm run typecheck:web
npm run typecheck:desktop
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

Use `npm run typecheck` instead of the two individual typechecks when shared code is affected.
`check:web-bundle` must follow `build:web` because it inspects `dist`. There is no `npm run lint`.
Run each bundle-size check immediately after its matching build, before another target overwrites
`dist`. The checks enforce the entry and complete static startup JavaScript budgets as well as
individual application chunk limits.
Run the matching notebook-bundle check after each build to execute the production editor modules;
source tests and compilation alone do not detect chunk initialization cycles.

For meaningful UI work, run `npm run dev:web` or `npm run dev:desktop` and inspect the changed
route, browser console/network, keyboard/focus behavior, async states, light/dark themes, and
relevant viewport sizes.

### Axum API (`backend/`)

```sh
cargo fmt --all -- --check
cargo check --locked --all-targets
cargo clippy --locked --all-targets -- -D warnings -D clippy::redundant_clone
QUARRY_TEST_DATABASE_URL=postgresql://localhost/Quarry_test cargo test --locked --all-targets
```

`autotests = false`; unit tests mirror `backend/src/` under `backend/tests/unit/`, and cross-module
suites live under `backend/tests/integration/`. Both are included manually with `#[path]`. Use
`cargo test <name-filter>` for focused tests. Do not invent `cargo test --test <file>` commands.

Real vector codec tests additionally require pgvector 0.8.6 provisioned once in the separate
`quarry_extensions` schema of the selected `_test` database. Use the explicit
`backend/tools/provision-pgvector.sql` procedure in `docs/ARCHITECTURE.md`; tests and
application startup never install or drop the extension. Document storage/search and durable
jobs now use schema 8.

Do not use `cargo run` as a routine check. Startup initializes/validates PostgreSQL and resumes durable template stages. Tests never reset the development database.

### Tauri shell (`frontend/src-tauri/`)

```sh
cargo fmt --all -- --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked --all-targets
```

Also run frontend desktop typechecking and boundary checks for native contract changes. Reserve
`npm run build:desktop` for packaging or release validation; it is substantially broader than a
normal code check.

## Change checklists

The root `./quarry web` and `./quarry desktop` launchers supervise Axum and the selected UI with
embedded templates. On macOS they start an existing Postgres.app 18 cluster if stopped. Docker is
not required. Axum opens its PostgreSQL pool during bootstrap; there is no separate database
connection preflight. PostgreSQL remains running after the launcher exits.

### When changing a frontend route or feature

- Update the shared route manifest once; verify both router targets.
- Preserve session/navigation state intentionally.
- Test loading, empty, error, and success behavior.
- Verify focus restoration and keyboard behavior for dialogs, menus, and view changes.
- Use lazy loading deliberately; do not hide correctness problems behind a fallback.

### When changing an API operation

- Update the domain contract and DTOs first.
- Update web and desktop adapters without bypassing their transport boundaries.
- Update Tauri relay/native code if method, body, bytes, multipart, or SSE behavior changed.
- Update Axum route, extractor, handler, service, and error mapping as needed.
- For backend validation/authorization changes, review check placement and test early rejection
  before protected work, plus the retained state-dependent guards. Run the architecture suite
  (directly or through the full backend gate); static dependency checks alone do not prove order.
- When a template operation changes, update and test the facade and native template routes,
  headers, request bounds, owner scoping, and error contract.
- Add contract/adapter and route tests; run both frontend typechecks and backend tests.
- Document compatibility or rollout implications.

### When changing PostgreSQL data shape

- Define canonical ownership and stable IDs before coding.
- For PostgreSQL, follow the dated MVP schema policy above: table recreation is acceptable;
  preserving migrations/backfills are required only when explicitly requested. State the reset
  scope and recovery behavior.
- Preserve data outside the intended PostgreSQL reset scope; use temporary databases in tests.
- Verify transactionality, idempotency, foreign keys, current-version uniqueness, and failure paths.
- Update operational rollout and recovery behavior in `docs/ARCHITECTURE.md` when it changes.

### When changing Tauri capabilities

- Prefer a narrow named command over a generic native escape hatch.
- Validate window/origin, identifiers, paths, sizes, MIME, and output.
- Scope permissions/CSP to the exact capability.
- Add Rust tests and TypeScript adapter tests.
- Verify no Tauri internals enter the web bundle.

## Security and data handling

- Treat `.env*`, local databases, API keys, tokens, absolute paths, user email, and document
  contents as sensitive. Do not print them in command output, fixtures, screenshots, or logs.
- Do not read or modify a real `.env` unless the user explicitly requests configuration work. Use
  the configuration sections of `docs/ARCHITECTURE.md` as the documented environment schema.
- Do not put provider keys or passwords in `VITE_*`, browser storage, client bundles, or Tauri
  command arguments. The user-authorized bearer-session cache in `localStorage` is a deliberate
  exception, documented in `docs/ARCHITECTURE.md`; never expand it to other secrets.
- Users have salted Argon2id password hashes; only public profile fields are serialized. Sessions
  store token digests in PostgreSQL. The app restores unexpired bearer sessions from origin-scoped
  `localStorage` and sends a matching `X-User-Id` consistency header; the token is the identity authority.
- User-provided API-key collection was removed. AI services use server-side `OPENAI_API_KEY`.
  Job titles grant no privileges. See `docs/ARCHITECTURE.md` for current limits and reset policy.
- Preserve request limits, filename/path validation, safe URL policy, CORS allowlists, sanitized
  error responses, and activity-log redaction.
- New server endpoints need real authorization before public production use; client-side route
  checks are not security boundaries.

## Generated, local, and ambiguous files

Do not hand-edit or commit generated/local outputs unless the task explicitly requires it:

- `frontend/node_modules/`, `frontend/dist/`
- `frontend/src-tauri/target/`, `frontend/src-tauri/gen/schemas/`
- `backend/target/`, `backend/data/`
- local `.env*` files and `*.log`

`frontend/tsconfig.node.tsbuildinfo` is tracked even though it is generated. Never edit it by
hand; review any regeneration carefully.

The duplicate icons under `backend/icons/`, empty/stale backend capability artifacts, and
any ignored retired storage remnants are not proven product contracts. Resolve ownership before expanding
or deleting them.

## Documentation rules

- Every feature, refactor, fix, API change, data change, configuration change, and infrastructure
  change ends with an architecture-impact check. Re-read the relevant sections of
  `docs/ARCHITECTURE.md` after implementation, not only before it.
- Update `docs/ARCHITECTURE.md` in the same change when the work alters any documented route,
  runtime boundary, module responsibility, data flow or schema, API contract, configuration,
  external integration, security/trust boundary, verification command, feature maturity, known
  limitation, or operational behavior.
- If no update is needed, say `Architecture impact: none — <reason>` in the handoff. Do not omit
  the check merely because the code change is small.
- Keep `docs/ARCHITECTURE.md` descriptive: distinguish current implementation, uncommitted work,
  known gaps, and intended evolution.
- Record durable decisions that change a trust boundary, runtime split, data owner, public API
  version, or destructive rollout in `docs/ARCHITECTURE.md`.
- Update commands from manifests, not memory. Never document a check that does not exist.
- Keep maintained technical documentation in the overall `docs/ARCHITECTURE.md`, code/tests,
  `AGENTS.md`, `CLAUDE.md`, and project skills. Do not create or restore feature-specific docs,
  companion guides, or standalone verification reports. Keep architecture updates concise.
- `plans/` and `discovery/` hold design inputs, not current implementation contracts. Report
  verification results in the task handoff instead of creating a report file.
- If code and documentation drift, update both in the same change or call out the drift explicitly.

## Definition of done

A change is ready only when:

- The requested behavior is complete across every affected runtime.
- `docs/ARCHITECTURE.md` was re-checked and either updated or an explicit no-impact reason is ready
  for the handoff.
- Architecture and security boundaries still hold.
- The mandatory simplicity review is complete; every added mechanism serves the current request.
- Relevant focused tests and broad gates pass.
- Meaningful UI behavior has been inspected when practical.
- The final diff contains no unrelated edits, generated artifacts, secrets, or accidental lockfile
  churn.
- `git diff --check` is clean and `git status --short` has been reviewed.
- The handoff reports exact commands and outcomes, skipped checks, remaining uncertainty, and any
  pre-existing failure separately.

## Post-feature refactoring review

After completing a feature and before handoff, use the
globally installed `$refactor` skill to look for opportunities to simplify the code
changed by the feature. Apply small, behavior-preserving improvements when they clearly improve
readability or maintainability. Keep the review scoped to the feature, preserve existing user
work, and follow this guide's verification and architecture-impact requirements for any changes.
If no useful refactor is warranted, leave the code as it is.

### Frontend review and guidance improvements

For frontend changes, also read the globally installed `$dev-refactor-frontend` skill alongside
[react-vite-development](.agents/skills/react-vite-development/SKILL.md). Keep both refactoring
skills global; do not add project-local copies. Resolve their SKILL.md paths from the current
Codex skill catalog.

Include a brief review coverage record for applicable architecture/state, accessibility and
interaction, visual consistency, performance, and verification concerns. Mark anything not
inspected or not applicable explicitly. Give confirmed findings file/line evidence, user impact,
a concrete remedy, and a disposition (fixed, deferred with a reason, or outside scope). For a
larger requested audit, map accepted findings to tasks and acceptance criteria; avoid duplicate
findings and mandatory report files for routine feature work.

Evaluate conflicting skill recommendations against Quarry's actual stack and contracts. When a
recommendation improves correctness, accessibility, maintainability, performance, or verification,
explain the evidence, tradeoffs, and checks, then update the affected Quarry guidance explicitly
in the same change before treating it as the new rule. A difference from Ring's preferred
framework or library is not itself a defect. Record adopted decisions in the affected guidance
and the [architecture maintenance contract](docs/ARCHITECTURE.md#maintenance-contract).
