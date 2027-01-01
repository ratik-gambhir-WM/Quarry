import { useState } from "react";
import { Link } from "react-router-dom";
import { useUser } from "../../auth/UserProvider";
import type { WorkspaceDeal } from "../../data/workspace";
import { Button, buttonVariants } from "../ui/stealth/button";
import { Dialog, DialogTrigger } from "../ui/dialog";
import { useGranolaConnection } from "./useGranolaConnection";
import { GranolaImportDialog } from "./GranolaImportDialog";
import { GranolaNotesList, granolaSettingsPath } from "./GranolaNotesList";
import { useGranolaNotes } from "./useGranolaNotes";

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
  const connected = state.status === "ready" && state.value.connected && state.value.available;
  return <section aria-label="Granola notes" className="my-6 rounded-xl border border-outline-variant bg-surface-container-lowest p-5 sm:p-6">
    <div className="space-y-2">
      <h3 className="text-base font-medium text-text-main">Granola notes</h3>
      <p className="text-sm leading-6 text-muted">Import meeting summaries or raw transcripts into this deal. Calendar entries stay separate.</p>
      {state.status === "loading" && <p role="status" className="text-sm text-muted">Checking Granola connection…</p>}
      {state.status === "error" && <div role="alert" className="space-y-3 text-sm"><p>{state.message}</p><Button onClick={refresh}>Retry connection</Button></div>}
      {state.status === "ready" && (!state.value.available ? <div className="space-y-3 text-sm text-muted"><p>Granola is unavailable in this workspace. Ask your administrator to enable it.</p><Button onClick={refresh}>Retry connection</Button></div> : !state.value.connected ? <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted">Connect your Granola account in Settings to browse notes.</p><Link className={buttonVariants()} to={granolaSettingsPath}>Connect Granola</Link></div> : !canUpload ? <p className="text-sm text-muted">Your account is connected. You need upload permission to import notes into this deal.</p> : null)}
    </div>
    {connected && canUpload && <ImportNotes dealId={dealId} showNotes={showNotes} />}
  </section>;
}

function ImportNotes({ dealId, showNotes }: { dealId: string; showNotes: boolean }) {
  const [open, setOpen] = useState(false);
  return showNotes ? <InlineNotes dealId={dealId} /> : <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button className="mt-4">Import from Granola</Button></DialogTrigger>
    {open && <GranolaImportDialog dealId={dealId} onClose={() => setOpen(false)} />}
  </Dialog>;
}

function InlineNotes({ dealId }: { dealId: string }) {
  const notes = useGranolaNotes();
  const [selected, setSelected] = useState("");
  const [open, setOpen] = useState(false);
  const note = notes.page.items.find((item) => item.id === selected);
  return <div className="mt-5 space-y-4">
    <GranolaNotesList notes={notes} selected={selected} onSelect={setSelected} />
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button disabled={!note}>Import from Granola</Button></DialogTrigger>
      {open && note && <GranolaImportDialog dealId={dealId} initialNote={note} onClose={() => setOpen(false)} />}
    </Dialog>
  </div>;
}
