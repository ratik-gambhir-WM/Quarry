import type { GranolaImportContent } from "../../contracts/granola";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, buttonVariants, Spinner } from "../ui/stealth/button";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { granolaSettingsPath, GranolaNotesList, GranolaNoteSummary } from "./GranolaNotesList";
import { useGranolaNotes, type GranolaNote } from "./useGranolaNotes";
import { useGranolaImport } from "./useGranolaImport";

export function GranolaImportDialog({ dealId, initialNote, onClose }: { dealId: string; initialNote?: GranolaNote; onClose: () => void }) {
  const [selected, setSelected] = useState(initialNote?.id ?? "");
  const [content, setContent] = useState<GranolaImportContent>("summary");
  const { state, importNote } = useGranolaImport(dealId);
  const processing = state.status === "submitting" || state.status === "processing";
  const done = state.status === "imported" || state.status === "alreadyImported";
  return <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-xl overflow-y-auto">
    <DialogHeader>
      <DialogTitle>Import from Granola</DialogTitle>
      <DialogDescription>{initialNote ? "Import this note’s summary or raw transcript into this deal’s Data Room." : "Choose a note, then import its summary or raw transcript into this deal’s Data Room."}</DialogDescription>
    </DialogHeader>
    {!done && <>
      {initialNote ? <GranolaNoteSummary note={initialNote} /> : <NotePicker selected={selected} onSelect={setSelected} disabled={processing} />}
      <fieldset disabled={processing} className="flex flex-wrap gap-4 text-sm">
        <legend className="mb-2 font-medium">Content to import</legend>
        <label className="flex min-h-9 cursor-pointer items-center gap-2"><input type="radio" className="accent-primary" name="granola-content" checked={content === "summary"} onChange={() => setContent("summary")} />Summary</label>
        <label className="flex min-h-9 cursor-pointer items-center gap-2"><input type="radio" className="accent-primary" name="granola-content" checked={content === "transcript"} onChange={() => setContent("transcript")} />Raw transcript</label>
      </fieldset>
      {content === "transcript" && <p className="text-xs leading-5 text-muted">Includes the original transcript text, speaker details and available timestamps. Granola or your workspace administrator may restrict transcript access.</p>}
      <p className="rounded-lg bg-surface-container p-3 text-xs leading-6 text-muted" id="granola-import-disclosure">The {content === "transcript" ? "raw transcript, speaker details, timestamps" : "summary"}, title, date, attendees and source link will be visible to everyone who can read this deal. The text is sent to OpenAI for processing. Private notes are never imported.{content === "summary" && " Transcripts are not included in a summary import."}</p>
    </>}
    <div aria-live="polite" aria-atomic="true">
      {processing && <div role="status" className="space-y-2 text-sm"><p className="flex items-center gap-2"><Spinner />{state.status === "submitting" ? "Starting import…" : state.reconnecting ? "Connection interrupted. Reconnecting…" : "Processing your document…"}</p><p className="text-xs leading-5 text-muted">You can close this dialog. An accepted import continues on the server.</p></div>}
      {done && <p role="status" className="py-4 text-sm">{state.status === "alreadyImported" ? "This content is already imported. Find it in the Data Room." : `${content === "transcript" ? "Transcript" : "Summary"} imported. Your document is ready in the Data Room.`}</p>}
    </div>
    {state.status === "failed" && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{state.error.message}</p>{state.error.needsConnection && <Link to={granolaSettingsPath} className="text-primary underline underline-offset-4">Open integration settings</Link>}</div>}
    <DialogFooter>
      <Button variant="ghost" onClick={onClose}>{done || processing ? "Close" : "Cancel"}</Button>
      {done ? <Link className={buttonVariants({ variant: "primary" })} to={`/hub/deals/${encodeURIComponent(dealId)}/data-room`}>Open Data Room</Link> : <Button variant="primary" disabled={!selected || processing || (state.status === "failed" && state.error.needsConnection)} aria-describedby="granola-import-disclosure" loading={processing} loadingText="Importing…" onClick={() => void importNote(selected, content)}>{state.status === "failed" ? "Retry import" : content === "transcript" ? "Import transcript" : "Import summary"}</Button>}
    </DialogFooter>
  </DialogContent>;
}

function NotePicker({ selected, onSelect, disabled }: { selected: string; onSelect: (id: string) => void; disabled: boolean }) {
  const notes = useGranolaNotes();
  return <GranolaNotesList notes={notes} selected={selected} onSelect={onSelect} disabled={disabled} />;
}
