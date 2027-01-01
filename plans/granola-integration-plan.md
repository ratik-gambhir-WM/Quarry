# RAT-14 — personal Granola connections and explicit imports

Reviewed against the current tree on 2027-01-01. Implement the backend and shared web/desktop
API contract; the account and meeting UI remains RAT-19 work. The backend and shared client
contract are implemented; live-account verification and the explicit rollout checks below remain.

## Review changes

- RAT-20 is implemented: UTF-8 Markdown already uses the normal document pipeline.
- Reuse the shared reqwest client, existing PostgreSQL pool, document admission lock, workers,
  progress events, permissions, publication and deletion. No sync worker, retries or provider framework.
- Record the import mapping **in the same transaction as job admission**. Merely returning the
  admitted file ID and inserting afterward leaves a crash/concurrency gap. Retain the note-to-input
  identity through job pruning; return a published file or active job, and allow failed jobs to retry.
- Normalize Granola note IDs to lowercase; the documented `not_` plus 14 alphanumeric characters
  is case-insensitive. Bound keys/cursors at the HTTP boundary and upstream responses/timeouts.
- Typed upstream DTOs omit private notes, transcripts and attachments. Do not request transcripts.
- Use ring's existing AES-256-GCM implementation as a direct dependency, random 96-bit nonces and
  user/provider-bound associated data. Keep the encryption key in server configuration only.

## Contract

All routes require a verified Quarry session and use camelCase JSON under `/api/v1`:

| Route | Request | Success |
| --- | --- | --- |
| `GET /connections/granola` | none | `{available, connected, connectedAt}` |
| `POST /connections/granola` | `{apiKey}` | same status after checking the key |
| `DELETE /connections/granola` | none | 204 |
| `GET /connections/granola/notes` | optional `cursor` | `{items: [{id,title,ownerName,createdAt}], nextCursor}` |
| `POST /deals/{deal_id}/granola/import` | `{noteId}` | `{jobId,filename}` or `{fileId}` |

Nullable: connectedAt, title, ownerName, nextCursor. The import boundary requires Upload and
does not retain a deal-wide admission hold during Granola I/O. Admission and canonical publication
recheck current permissions transactionally. Denied deal capabilities remain Quarry's 403;
non-members retain the existing resource-hiding 404 policy. Granola 403 identifies the provider.
Rejected connecting key: 400; absent/rejected saved key: 409;
missing/unsummarized note: 404; provider rate limit/outage/unconfigured capability: 503.
Provider failures never become Quarry 401 or authentication rate-limit errors.

## Implementation

1. Add a bounded typed Granola GET client using the published API only, with no automatic retry.
2. Add owner-scoped encrypted connections and deal/note import identities in PostgreSQL schema 7.
3. Keep Granola handlers, service, repository, models and credential handling under
   `backend/src/domains/integrations/granola/`, with mirrored unit tests. Compose Granola routes
   in bootstrap through `integrations::granola`. Other providers get their own sibling modules.
4. Expose the existing document admission transaction through a narrow document facade. Reuse
   its queue lock and transaction so the mapping and immutable input commit together.
5. Render deterministic Markdown containing title, meeting date (creation date fallback), attendees,
   source URL and summary_markdown (summary_text fallback), without import time or private fields.
6. Add the shared TypeScript contract and both adapters using existing native JSON relays.
   Load the small provider adapter through `await api.granola()` when first used: measuring the
   eager implementation exceeded the 350,000-byte web startup budget by 143 bytes. This keeps
   unused integration code out of startup without changing budgets or unrelated features.
7. Cover provider parsing/errors/timeouts, credential authentication/isolation, handler validation
   and authorization order, concurrent admission, retry/pruning, deletion and adapter parity.
8. Update docs/ARCHITECTURE.md and run the affected backend, frontend and native verification gates.

## Rollout and external evidence

- `QUARRY_GRANOLA_ENCRYPTION_KEY`: standard base64 encoding of 32 random bytes. Missing means
  unavailable; malformed values fail startup. Keep it stable across restarts. Changing or losing it
  requires reconnecting users; it does not alter imported documents. Never put it in VITE variables.
- Schema 6 is refused intact. Rollout requires a drained, explicit `reset_postgres --confirm-reset`
  of the intended Quarry database under the MVP policy. This implementation does not run that reset.
- Personal keys require Business/Enterprise eligibility and allowed scopes. The public API does
  not expose a key-kind/owner introspection endpoint; Quarry cannot prove a pasted key is personal.
  Users must supply their own personal key. No shared workspace key is configured by Quarry.
- Published [API access guidance](https://docs.granola.ai/introduction),
  [list](https://docs.granola.ai/api-reference/list-notes) and
  [get](https://docs.granola.ai/api-reference/get-note) were reviewed. Use synthetic fixtures;
  no live account, eligible subscription or authorized meeting data was supplied for verification.
- The [December 2025 Platform Terms](https://www.granola.ai/static/Granola-Platform-Terms-2025-12-19.pdf)
  were reviewed for credential security, customer data rights and third-party integrations
  (§§3.1–3.2, 3.4–3.6). They do not by themselves establish customer-specific approval for this
  deployment. Confirm applicable workspace/customer terms and meeting-sharing rights before rollout.
- Imported summaries are visible to deal readers and processed by OpenAI like other documents.
  Disconnect deletes credentials, retaining imported files. Repeat imports do not refresh notes.

## Acceptance / remaining external checks

Connect/status/replace/disconnect are private to the session owner; credentials never appear in
responses/logs. Pagination preserves the provider cursor. Upload-authorized imports become normal
deal documents; concurrent/repeated imports converge, including after job pruning. Revocation and
deletion fence late writes. Private fields never enter document bytes. Both runtime adapters agree.
Live list/get/import and customer-specific eligibility/terms remain explicit rollout checks.
