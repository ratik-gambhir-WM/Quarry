import { useId } from "react";
import { Link } from "react-router-dom";
import { Button } from "../ui/stealth/button";
import type { GranolaNote, useGranolaNotes } from "./useGranolaNotes";

export const granolaSettingsPath = "/hub/account?tab=integrations";

export function GranolaNotesList({ notes, selected, onSelect, disabled = false }: {
  notes: ReturnType<typeof useGranolaNotes>;
  selected: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
}) {
  const { page, loading, error, loadMore } = notes;
  const radioName = useId();
  return <div className="min-h-24 space-y-3">
    {loading && <p role="status" className="py-3 text-sm text-muted">Loading Granola notes…</p>}
    <GranolaNotesStatus notes={notes} />
    {!!page.items.length && <fieldset disabled={disabled} className="max-h-72 overflow-y-auto overscroll-contain rounded-lg border border-outline-variant">
      <legend className="sr-only">Choose a Granola note</legend>
      {page.items.map((note) => <label key={note.id} className="flex min-h-16 cursor-pointer items-start gap-3 border-b border-outline-variant p-3 last:border-0 hover:bg-surface-container-high has-[:checked]:bg-primary/5 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-primary">
        <input type="radio" name={radioName} className="mt-1 accent-primary" value={note.id} checked={selected === note.id} onChange={() => onSelect(note.id)} />
        <GranolaNoteSummary note={note} />
      </label>)}
    </fieldset>}
    {page.nextCursor && !error && <Button onClick={loadMore} disabled={disabled || loading}>Load more</Button>}
  </div>;
}

export function GranolaNotesStatus({ notes }: { notes: ReturnType<typeof useGranolaNotes> }) {
  const { page, loading, error, loadMore } = notes;
  return <>
    {error && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{error.message}</p>
      {error.needsConnection ? <Link to={granolaSettingsPath} className="text-primary underline underline-offset-4">Open integration settings</Link> : <Button onClick={loadMore} disabled={loading}>Retry notes</Button>}
    </div>}
    {!loading && !error && !page.items.length && <p className="py-6 text-sm leading-6 text-muted">No notes to import. Only notes with a finished Granola summary appear here.</p>}
  </>;
}

export function GranolaNoteSummary({ note }: { note: GranolaNote }) {
  return <span className="min-w-0 flex-1">
    <span className="block break-words text-sm font-medium text-text-main">{note.title?.trim() || "Untitled note"}</span>
    <span className="mt-0.5 block text-xs leading-5 text-muted">{note.ownerName || "Unknown owner"} · Created <time dateTime={note.createdAt}>{formatGranolaDate(note.createdAt)}</time></span>
  </span>;
}

function formatGranolaDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
