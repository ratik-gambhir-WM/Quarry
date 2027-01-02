import { useState } from "react";
import { Link } from "react-router-dom";
import { useUser } from "../../auth/UserProvider";
import type { WorkspaceDeal } from "../../data/workspace";
import { Button, buttonVariants } from "../ui/stealth/button";
import { Dialog, DialogTrigger } from "../ui/dialog";
import { useGranolaConnection } from "./useGranolaConnection";
import { GranolaImportDialog } from "./GranolaImportDialog";
import { Skeleton } from "../ui/skeleton";
import { GranolaNotesStatus, GranolaNoteSummary, granolaSettingsPath } from "./GranolaNotesList";
import { useGranolaNotes, type GranolaNote } from "./useGranolaNotes";

export function GranolaDealPanel({ deal, showNotes = false }: { deal: WorkspaceDeal; showNotes?: boolean }) {
  return deal.persisted ? <SessionDealPanel deal={deal} showNotes={showNotes} /> : null;
}

function SessionDealPanel({ deal, showNotes }: { deal: WorkspaceDeal; showNotes: boolean }) {
  const { user, generation } = useUser();
  if (!user) return null;
  return <DealPanel key={`${generation}:${deal.room.id}`} dealId={deal.room.id} canUpload={!!deal.persisted?.capabilities?.upload} showNotes={showNotes} />;
}

function DealPanel({ dealId, canUpload, showNotes }: { dealId: string; canUpload: boolean; showNotes: boolean }) {
  const { state, refresh } = useGranolaConnection();
  const ready = state.status === "ready" ? state.value : null;
  const Heading = showNotes ? "h2" : "h3";
  const canImport = !!ready?.available && ready.connected && canUpload;
  const description = state.status === "loading" ? "Checking Granola connection…"
    : state.status === "error" ? state.message
    : !ready?.available ? "Granola is unavailable in this workspace. Ask your administrator to enable it."
    : !ready.connected ? "Connect your Granola account in Settings to browse notes."
    : !canUpload ? "Your account is connected. You need upload permission to import notes into this deal."
    : showNotes ? "Choose a meeting to add its summary or transcript to this deal’s Data Room."
    : "Add a meeting summary or transcript to this deal’s Data Room.";

  return (
    <section aria-label="Granola notes" className={showNotes ? "py-10" : "mb-8 border-y border-outline-variant py-5"}>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <Heading className={showNotes ? "type-h1 text-text-main" : "text-base font-medium text-text-main"}>Granola notes</Heading>
          <p className="mt-1 text-[13px] leading-6 text-muted" role={state.status === "error" ? "alert" : state.status === "loading" ? "status" : undefined}>{description}</p>
        </div>
        {state.status === "error" || (ready && !ready.available) ? <Button onClick={refresh}>Retry connection</Button>
          : ready && !ready.connected ? <Link className={buttonVariants()} to={granolaSettingsPath}>Connect Granola</Link>
          : canImport && !showNotes ? <ImportAction key={ready?.connectedAt} dealId={dealId} /> : null}
      </header>
      {canImport && showNotes ? <InlineNotes key={ready?.connectedAt} dealId={dealId} /> : null}
    </section>
  );
}

function ImportAction({ dealId }: { dealId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button>Import from Granola</Button></DialogTrigger>
      {open && <GranolaImportDialog dealId={dealId} onClose={() => setOpen(false)} />}
    </Dialog>
  );
}

function InlineNotes({ dealId }: { dealId: string }) {
  const notes = useGranolaNotes();
  const [visible, setVisible] = useState(5);
  const { page, loading, error, loadMore } = notes;
  const hasMore = page.items.length > visible || !!page.nextCursor;

  function showMore() {
    if (visible + 10 > page.items.length && page.nextCursor) loadMore();
    setVisible((count) => count + 10);
  }

  return (
    <div className="mt-6">
      {page.items.length > 0 ? (
        <ul aria-label="Recent Granola notes" className="divide-y divide-outline-variant/70 border-y border-outline-variant/70">
          {page.items.slice(0, visible).map((note) => <NoteRow dealId={dealId} key={note.id} note={note} />)}
        </ul>
      ) : loading ? (
        <div role="status">
          <span className="sr-only">Loading Granola notes…</span>
          <div aria-hidden="true" className="divide-y divide-outline-variant/70 border-y border-outline-variant/70">
            {[0, 1, 2].map((id) => <div className="space-y-2.5 py-4" key={id}><Skeleton className="h-4 w-72 max-w-full" /><Skeleton className="h-3 w-40" /></div>)}
          </div>
        </div>
      ) : null}
      <GranolaNotesStatus notes={notes} />
      {hasMore && !error && page.items.length > 0 ? (
        <Button className="mt-3 -ml-3" variant="ghost" onClick={showMore} loading={loading}>Show more notes</Button>
      ) : null}
    </div>
  );
}

function NoteRow({ dealId, note }: { dealId: string; note: GranolaNote }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <button
            className="-mx-3 flex w-[calc(100%+1.5rem)] items-center justify-between gap-4 rounded-sm px-3 py-3.5 text-left transition-colors active:bg-surface-container-high focus-visible:-outline-offset-2! motion-reduce:transition-none"
            type="button"
          >
            <GranolaNoteSummary note={note} />
            <span className={buttonVariants({ size: "sm" })}>Import</span>
          </button>
        </DialogTrigger>
        {open && <GranolaImportDialog dealId={dealId} initialNote={note} onClose={() => setOpen(false)} />}
      </Dialog>
    </li>
  );
}
