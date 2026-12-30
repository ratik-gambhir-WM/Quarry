# File permanent deletion plan

Written 2026-11-06. Revised 2026-12-29 against `main` at `669490c`. Status: proposed; not implemented.

This is a design input. [Architecture](../docs/ARCHITECTURE.md) describes implemented behavior.
The revision replaces the original SQLite and graph-store design: PostgreSQL now holds all file
content and search data, so one transaction can delete a file completely.

## 1. Outcome and scope

Let a deal owner or manager permanently delete one uploaded file from a deal, identified by
`deal_id` and `file_id`. There is no trash or restore.

| Deleted | How |
| --- | --- |
| File, versions and original bytes | Delete the `quarry_files` row; foreign keys cascade |
| Current-content claim, identity manifest, chunk identities, search text, embeddings and image recovery | Same cascade |
| Upload jobs for the file, including input bytes and results | Explicit delete from `document_jobs` |
| Retained content-to-file identity | Explicit delete from `document_input_identities` |
| "Document uploaded" activity for the file's versions | Explicit delete from `deal_activity_events` |
| Cached previews | Clear the in-memory preview cache after commit |

**Decided 2026-12-29:** add one deal activity entry recording the deleted file's name, who deleted it
and when. Everyone who can read the deal can see it, and it stays until the deal is deleted. It holds
no file ID, content or content hash.

Keep the deal, memberships, other files, templates, notebooks, chats, and identical files in other
deals. Existing chat messages may still contain text derived from the file. Deletion does not
affect the user's original file, downloaded copies, backups, or anything a provider has retained,
and it does not promise forensic erasure of database storage.

## 2. Current implementation

- [Document store](../backend/src/domains/documents/store/repository.rs) owns files, versions,
  blobs and the single transaction that publishes a processed document.
- [Schema](../backend/src/app/schema.sql) already cascades from `quarry_files` through versions to
  blobs, manifests, chunk identities, chunks and image recovery. `document_jobs` and
  `document_input_identities` hold a `file_id` without a foreign key, so they do not cascade.
- [Document jobs](../backend/src/domains/documents/ingestion/job_repository.rs) are durable.
  Workers hold a claim token that is checked again inside the publishing transaction.
- [Document viewing](../backend/src/domains/documents/viewing/service.rs) has a bounded in-memory
  preview cache. Its key is based on content, not file ID, and `evict_previews` clears all of it.
- [Membership policy](../backend/src/domains/memberships/model.rs) grants `Edit` to owners and
  managers of deals that are not archived.
- [Deal deletion](../backend/src/domains/deals/deletion/service.rs) is a separate, durable
  background workflow. File deletion does not need one.

## 3. API and authorization

Add `DELETE /api/v1/deals/{deal_id}/documents/{file_id}`.

- Return `204` once the deletion has committed.
- Return `404` if the file does not exist in that deal. This includes a repeated request after a
  successful deletion.
- **Decided 2026-12-29:** owners and managers can delete files. Contributors cannot, even for files
  they uploaded. Require the `Edit` capability, which matches this rule. Add this path to the
  [auth boundary](../backend/src/app/http/auth.rs), which rejects unrecognized deal routes, and
  check the capability again inside the transaction.
- **Decided 2026-12-29:** files in archived deals cannot be deleted individually. `Edit` already
  enforces this. Owners can still delete the whole archived deal.
- Validate both IDs in the handler. Take the user from the verified session.

No operation ID, status endpoint or background worker is needed. No revision parameter is proposed
because `quarry_files` has no revision column and deletion covers every version.

## 4. Deletion transaction

Add one method to the document store. In a single transaction:

1. Take the existing document-admission lock. This prevents a concurrent upload of the same
   content from being accepted against the old file ID.
2. Take the deal lifecycle guard in `Share` mode, as other document writes do, and require `Edit`.
3. Lock the matching `quarry_files` row for update. Return not found if it is missing, belongs to
   another deal, or has `deleted_at` set.
4. Read the file's display name and version IDs.
5. Delete `document_uploaded` activity in this deal whose target is one of those versions.
6. Delete every `document_jobs` row for this deal and file, whichever user started it.
7. Delete the `document_input_identities` row for this deal and file.
8. Delete the `quarry_files` row and let the cascades remove the rest.
9. Add the `document_deleted` activity entry with the user and file name, and no target ID.

Keep this lock order: admission, deal guard, file, jobs. It matches the existing upload paths and
avoids deadlocks. The admission lock helper is private to the job repository today; share it rather
than copying it. Any failure rolls back the whole deletion.

After commit, call `evict_previews`.

### Concurrent work

- **Upload being processed:** deleting its job invalidates the claim. The worker may finish its
  current provider call, but its publishing transaction then fails and rolls back.
- **Open upload progress stream:** the stream ends without a final event because the job is gone.
  The client already reports this as a connection error; confirm the message makes sense here.
- **Same file uploaded again:** once deletion commits, the upload gets a new file ID.
- **Preview being generated:** it can finish and add an entry to the preview cache after eviction.
  The entry cannot be reached through the deleted file, and is removed by normal cache limits, the
  next eviction or a restart. Accept this unless immediate removal from memory is required.
- **Deal deletion or access change:** these take the deal guard in `Update` mode, so they cannot
  overlap with the file deletion transaction.

## 5. Client changes

- Add `deleteDealDocument(dealId, fileId)` to
  [quarryApi.ts](../frontend/src/contracts/quarryApi.ts), the
  [web documents client](../frontend/src/api/http/documents.ts) and the
  [desktop adapter](../frontend/src/api/tauriQuarryApi.ts).
- Use the existing desktop DELETE relay. It accepts this path and expects `204`, so no new Tauri
  command is expected.
- Add **Delete permanently** for stored files in the Data Room. Hide it for local-folder files and
  for users without the `edit` capability; the server remains the authority.
- Confirm with the existing alert dialog. Name the file and say that all saved versions are removed
  for everyone and cannot be restored. Do not require typing a phrase.
- Prevent duplicate submissions. Keep the dialog open with an error and a retry if the request
  fails. After an uncertain failure, treat `404` on retry as already deleted.
- On success, close the document's tab, which drops its cached preview and text, then reload the
  stored file list. Clear matching search results and unsent chat references to the file.
- Restore focus to a sensible remaining control and announce the result.
- Add a nullable `targetName` to `DealActivityEvent` in
  [dealMemberships.ts](../frontend/src/contracts/dealMemberships.ts), and show the file name for
  deletion entries in [DealActivity](../frontend/src/components/deal-room/DealActivity.tsx). The
  existing icon color rules already treat `_deleted` as a removal.

A chat request that still references a deleted file already returns a clear "no longer available"
error.

## 6. Data and rollout

The deletion entry needs a schema change:

- Add `document_deleted` to the allowed kinds in `deal_activity_events`.
- Add a nullable `target_name` column for the deleted file's name. Existing kinds leave it empty.
- Extend the shared activity helper and the activity response in
  [memberships](../backend/src/domains/memberships/repository.rs) to write and return it.
- Raise the schema version in [migrations](../backend/src/app/migrations.rs) and update its tests.
  The version is 6 today; use the next number available when this is implemented.

**Decided 2026-12-29:** existing Quarry databases may be reset for this change. Quarry will not start
against the older schema, and `reset_postgres --confirm-reset` permanently deletes product data. No
data-preserving migration is needed. Run the reset only at rollout; it has not been run. If this
ships together with Linear issue RAT-14, which also changes the schema, use one version change and
one reset for both.

No new configuration is needed.

Orphan cleanup from the original plan is no longer needed. Quarry does not read the retired graph
stores, and deleting those stores needs separate authorization.

If the Granola import in Linear issue RAT-14 lands first, deleting an imported file must allow that
note to be imported again.

## 7. Verification

Use the isolated PostgreSQL test database, never local product data.

- Owners and managers can delete; contributors, viewers, non-members and archived deals are refused.
- A file ID from another deal returns `404` and nothing is deleted.
- No rows remain for the file in any table listed in section 1, and it no longer appears in lists,
  previews or search.
- An identical file in another deal is unaffected.
- A successful deletion adds exactly one activity entry with the correct user, time and file name. A
  refused, repeated or rolled-back deletion adds none.
- Existing activity entries still load, with no `targetName` value.
- A failure partway through rolls back everything.
- A queued or running job for the file cannot bring it back.
- A concurrent upload of the same content either finishes before deletion and is removed, or gets a
  new file ID.
- Deleting twice returns `204`, then `404`. Uploading the same content again works.
- Access revoked before the transaction starts prevents deletion.
- Web and desktop adapters send the same request and handle `204`, `403`, `404` and failures.
- The dialog's pending, error, retry, success, keyboard and focus behavior works, and an open preview
  of the deleted file closes.

Run the focused tests, then the full backend, frontend and Tauri checks in the
[agent guide](../AGENTS.md). Update the route table, permissions and feature status in
[Architecture](../docs/ARCHITECTURE.md) when this is implemented.
