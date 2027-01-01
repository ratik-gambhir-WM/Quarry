# Markdown and plain text ingestion plan

Written 2026-12-30 against `main` at `63007f1`. Status: proposed; not implemented.

This is a design input. [Architecture](../docs/ARCHITECTURE.md) describes implemented behavior.

## 1. Outcome and scope

Let a user upload `.md` and `.txt` files to a deal. Quarry chunks, embeds, classifies, stores,
searches and previews them through the same pipeline as every other deal document.

The change adds one parser and extends the existing file-type checks. It needs no new route, table,
schema version, database reset, worker, configuration or dependency.

## 2. Current implementation

A deal upload goes through these steps:

1. The [upload handler](../backend/src/domains/documents/ingestion/handler.rs) checks the extension
   and size, then queues a durable job.
2. The [ingestion service](../backend/src/domains/documents/ingestion/service.rs) sends the bytes to
   [`QuarryFile`](../backend/src/domains/documents/formats/mod.rs), which picks a parser by extension.
3. The parser returns a `Document` and its `DocumentChunk`s. Each parser splits its text with the
   shared [`token_bounded_ranges`](../backend/src/domains/documents/formats/text_chunking.rs), at up
   to 800 tokens per chunk.
4. The service classifies and embeds the chunks, then
   [document commit](../backend/src/domains/documents/ingestion/document_commit.rs) publishes
   everything in one transaction.

Steps 3 and 4 do not depend on the original format once text exists. What blocks Markdown and text:

| Place | Today |
| --- | --- |
| [Upload validation](../backend/src/domains/documents/ingestion/handler/validate.rs) | Rejects `.md` and `.txt` with `400` |
| [`QuarryFile`](../backend/src/domains/documents/formats/mod.rs) | Has no text variant |
| [Document viewing](../backend/src/domains/documents/viewing/service.rs) | Cannot make a PDF preview or return text for these types |
| [Upload dialog](../frontend/src/components/data-room/UploadFilesModal.tsx) | Leaves them out of the file picker, checks and hint |

Already in place:

- The shared [file policy](../backend/src/shared/file_policy.rs) maps `.md` to `text/markdown` and
  `.txt` to `text/plain`, and document commit uses that mapping.
- Assistant chat already accepts UTF-8 `.md` and `.txt`, including stored files referenced with `@`.
- The frontend already has file-type labels for Markdown and text.
- The desktop upload relay already falls back to a generic MIME type when the browser gives none.

## 3. Design

### Parser

Add `formats/text.rs`, following [`docx.rs`](../backend/src/domains/documents/formats/docx.rs):

- `parse_text_from_bytes` returns the readable text.
- `parse_text_chunks_from_bytes` returns a `TextAssembly` with the document and its chunks.

Add one `Text` variant to `QuarryFile` and `ParsedQuarryFile` for both extensions. Set `source_type`
to the file's lowercase extension, because document commit requires the two to match.

Text rules:

- Accept UTF-8 only, and drop a leading byte-order mark.
- Reject other encodings, NUL characters (PostgreSQL text cannot store them) and files with only
  whitespace.
- Otherwise keep the text unchanged. Markdown syntax stays in the chunks, so headings, lists, tables
  and links reach search and the model as written.

Call the same `parse_text_from_bytes` in the upload handler. Failed jobs only show a generic message,
so checking there gives the user a specific `400` before a job is queued.

### Chunking

Use `token_bounded_ranges`, as the other parsers do. Chunk offsets refer to the text returned by
`parse_text_from_bytes`. Leave page numbers and section titles empty, as DOCX does.

Heading-aware splitting is not included. Search returns a chunk's section title but does not match on
it, so headings help only as chunk text, which they already are.

**Fix the chunker's speed as part of this work.** For every chunk, it searches from the whole
remaining text, so time grows with the square of the file size. Text files make this easy to hit,
because all of their bytes are text. A standalone release build of the current function measured:

| Text size | Current | With a bounded search |
| --- | --- | --- |
| 1 MB | 3.5 s | 0.6 s |
| 10 MB | about 6 minutes (estimated) | 5.4 s |
| 50 MB | hours (estimated) | 27 s |

Jobs time out after 570 seconds, so text of roughly 13 MB or more would fail today. Limit each search to
the next 32,768 characters:

```rust
let mut high = (start_index + 32_768).min(boundaries.len() - 1);
```

This also keeps every chunk under the store's 131,072-byte limit.

This changes a function every format uses. Across four repository files, chunk counts were the same,
but some boundaries moved in three of them. Chunks remain contiguous and within 800 tokens. Documents
already stored are not re-chunked.

The store also refuses documents over 10,000 chunks, about 40 MB of ordinary English text. That check
runs after embedding, so have the text parser reject such files first and avoid paying for a job that
cannot finish.

### Embedding, classification and storage

No changes. Batching, provider limits, retries, deduplication, authorization and the publishing
transaction all work on chunks and bytes. Uploading identical bytes as both `.md` and `.txt` counts
as the same content, as it does for other formats.

### Preview and extracted text

- **PDF preview:** add a text case to `PreviewConversion` that calls the existing
  `render_text_as_pdf`, now used as the DOCX fallback. Make its DOCX-specific error and PDF creator
  text generic. LibreOffice is not needed.
- **Text route:** return the parsed text with `sourceKind` `md` or `txt`.

The preview shows Markdown source, not formatted Markdown. The existing renderer also removes
indentation and replaces characters outside basic ASCII with `?`, so "José" appears as "Jos?". Only
the preview is affected; stored text, search and chat keep the original characters.

### Frontend

- Add `md` and `txt` to the upload dialog's allowed extensions, `accept` list and hint.
- Add `md` and `txt` to `DealDocumentText.sourceKind` in the
  [API contract](../frontend/src/contracts/quarryApi.ts).

No web adapter, desktop adapter or native command changes are expected.

## 4. Implementation steps

1. Bound the search in `token_bounded_ranges` and add its tests.
2. Add `formats/text.rs`, the `Text` variant and the ingestion match arm.
3. Allow both extensions in upload validation, check the content, and update both error messages that
   list supported types.
4. Add the PDF preview and text route cases.
5. Update the upload dialog and `sourceKind`.
6. Update the supported formats in [Architecture](../docs/ARCHITECTURE.md): the feature table, the
   document routes and the ingestion notes.

## 5. Tests

Two existing tests use `notes.txt` as an unsupported file: `upload_dispatch_selects_modern_office_formats_case_insensitively`
and `process_file_rejects_unsupported_uploads_at_the_handler_boundary`. Switch them to a type that
stays unsupported, such as `.rtf`.

- **Parser:** both extensions in any letter case, exact chunk text and offsets, multi-byte characters,
  byte-order mark, invalid UTF-8, NUL, whitespace only, and too many chunks.
- **Chunker:** contiguous chunks within the token limit across the search window, and long runs of
  spaces staying under the store's byte limit.
- **Upload route:** both types accepted on `/api/v1` and `/api`; invalid content returns `400` and
  queues no job.
- **Ingestion:** a Markdown file completes with embeddings and a classification, appears in keyword
  search, and is skipped when uploaded again.
- **Viewing:** PDF preview works without LibreOffice; the text route returns the original text.
- **Frontend:** the dialog accepts `.md` and `.txt`, including when the browser gives no MIME type.

Run the full backend checks, frontend typechecks, tests and boundary checks, and both UI builds with
their bundle checks. Then upload one real file of each type and check its preview, search and chat use.

## 6. Acceptance criteria

- A user with upload permission can add `.md` and `.txt` files on web and desktop.
- Each file is chunked, embedded, classified, searchable, previewable and usable in chat.
- Unreadable text files are rejected on upload with a clear reason.
- A 10 MB text file finishes chunking well within the job time limit.
- Existing formats and stored documents keep working without a database reset.

## 7. Relationship to Granola

**Decided 2026-12-30:** build this first.
[RAT-14](https://linear.app/rgambhir/issue/RAT-14/implement-granola-integration-in-the-rustaxum-backend)
is blocked by this work and will then import each Granola note as a `.md` file instead of converting
it to DOCX.

## 8. Out of scope

Other text types (`.markdown`, `.csv`, `.json`, `.html`), other encodings, heading-aware chunking,
formatted Markdown preview, previews of files in a linked local folder, and re-processing existing
documents.
