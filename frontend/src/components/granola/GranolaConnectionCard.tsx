import type { GranolaConnectionStatus } from "../../contracts/granola";
import { useId, useLayoutEffect, useRef, useState, type Ref } from "react";
import granolaLogo from "../../assets/integrations/granola.svg";
import { useUser } from "../../auth/UserProvider";
import { WorkspaceCard } from "../hub/WorkspaceCard";
import { Button } from "../ui/stealth/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from "../ui/dialog";
import { PasswordField } from "../ui/password-field";
import { useGranolaConnection, useGranolaConnectionForm } from "./useGranolaConnection";

export function GranolaConnectionCard() {
  const { user, generation } = useUser();
  return user ? <ConnectionCard key={generation} /> : null;
}

function ConnectionCard() {
  const actionRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusAfterConnect = useRef(false);
  const { state, refresh, replace } = useGranolaConnection();
  const [dialog, setDialog] = useState<"key" | "disconnect" | null>(null);
  const connected = state.status === "ready" && state.value.connected;
  const available = state.status === "ready" && state.value.available;

  useLayoutEffect(() => {
    if (connected && focusAfterConnect.current) {
      focusAfterConnect.current = false;
      actionRef.current?.focus();
    }
  }, [connected]);

  function saved(status?: GranolaConnectionStatus) {
    focusAfterConnect.current = !connected && !!status?.connected;
    replace(status ?? { available, connected: false, connectedAt: null });
    setDialog(null);
  }
  const returnFocus = () => (actionRef.current ?? inputRef.current)?.focus();

  return (
    <WorkspaceCard radius="compact" className="flex flex-col p-5 sm:p-6" aria-label="Granola">
      <div className="flex items-center justify-between gap-4">
        <img src={granolaLogo} alt="" width={44} height={44} className="size-11 shrink-0 rounded-lg object-contain" />
        <span role="status" className={connected ? "text-xs text-success" : "text-xs text-muted"}>
          {state.status === "loading" ? "Checking connection…" : state.status === "error" ? "Connection unavailable" : !available ? "Unavailable" : connected ? "Connected" : "Not connected"}
        </span>
      </div>
      <h4 className="mt-5 text-base font-medium text-text-main">Granola</h4>
      <p className="mb-6 mt-2 flex-1 text-sm leading-6 text-muted">
        Bring meeting summaries and raw transcripts from your Granola account into a deal.
      </p>
      {state.status === "error" && <p role="alert" className="mb-4 text-sm text-destructive">{state.message}</p>}
      {state.status === "ready" && !available && (
        <p className="mb-4 text-sm leading-6 text-muted" id="granola-unavailable">
          Granola needs to be enabled for this workspace before you can connect. Ask your administrator to enable it, then retry.
        </p>
      )}
      {state.status === "ready" && connected && state.value.connectedAt && (
        <p className="mb-4 text-xs text-muted">Connected on {new Date(state.value.connectedAt).toLocaleDateString()}</p>
      )}
      {state.status === "ready" && !connected && (
        <KeyForm available={available} connected={false} inputRef={inputRef} onSuccess={saved} />
      )}
      <div className="flex flex-wrap gap-2">
        {state.status === "loading" ? <Button disabled>Connect Granola</Button> : state.status === "error" || !available ? (
          <Button ref={actionRef} className="mt-3" onClick={refresh}>Retry connection</Button>
        ) : connected ? (
          <Dialog open={dialog === "key"} onOpenChange={(open) => setDialog(open ? "key" : null)}>
            <DialogTrigger asChild><Button ref={actionRef}>Replace key</Button></DialogTrigger>
            {dialog === "key" && <ConnectionForm connected mode="key" onReturnFocus={returnFocus} onSuccess={saved} onClose={() => setDialog(null)} />}
          </Dialog>
        ) : null}
        {connected && (
          <Dialog open={dialog === "disconnect"} onOpenChange={(open) => setDialog(open ? "disconnect" : null)}>
            <DialogTrigger asChild><Button variant="ghost">Disconnect Granola</Button></DialogTrigger>
            {dialog === "disconnect" && <ConnectionForm connected mode="disconnect" onReturnFocus={returnFocus} onSuccess={saved} onClose={() => setDialog(null)} />}
          </Dialog>
        )}
      </div>
    </WorkspaceCard>
  );
}

function KeyForm({ available, connected, inputRef, onSuccess, onCancel }: {
  available: boolean;
  connected: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onSuccess: (status?: GranolaConnectionStatus) => void;
  onCancel?: () => void;
}) {
  const { apiKey, setApiKey, saving, error, save } = useGranolaConnectionForm("key", onSuccess);
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (available) void save(); }}>
      <p className="text-xs leading-5 text-muted" id={helpId}>
        Create a personal API key in Granola’s desktop app. A Business or Enterprise plan is required.
        {" "}Quarry stores your key encrypted and uses it only to read your notes.
        {connected && " Your current connection stays in place if the replacement fails."}
      </p>
      <div className="space-y-2">
        <label className="block text-sm font-medium" htmlFor={id}>Personal API key</label>
        <PasswordField
          id={id}
          ref={inputRef}
          visibilityLabel="API key"
          placeholder="Paste your Granola API key"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          aria-describedby={`${helpId}${!available ? " granola-unavailable" : ""}${error ? ` ${errorId}` : ""}`}
          aria-invalid={!!error}
          disabled={!available || saving}
          required
        />
      </div>
      {error && <p id={errorId} role="alert" className="text-sm text-destructive">{error}</p>}
      <div className={`flex flex-wrap gap-2 ${connected ? "justify-end" : ""}`}>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" disabled={!available || !apiKey.trim()} loading={saving} loadingText="Connecting…">
          {connected ? "Save key" : "Connect Granola"}
        </Button>
      </div>
    </form>
  );
}

function ConnectionForm({ mode, connected, onSuccess, onClose, onReturnFocus }: {
  mode: "key" | "disconnect";
  connected: boolean;
  onSuccess: (status?: GranolaConnectionStatus) => void;
  onClose: () => void;
  onReturnFocus: () => void;
}) {
  const saved = useRef(false);
  const completed = (status?: GranolaConnectionStatus) => { saved.current = true; onSuccess(status); };
  return (
    <DialogContent className="max-w-md" onCloseAutoFocus={(event) => { if (saved.current) { event.preventDefault(); onReturnFocus(); } }}>
      <DialogHeader>
        <DialogTitle>{mode === "disconnect" ? "Disconnect Granola?" : "Replace your Granola key"}</DialogTitle>
        <DialogDescription>
          {mode === "disconnect" ? "Notes already imported into deals will stay. You can reconnect at any time." : "Paste a new personal API key to replace your current connection."}
        </DialogDescription>
      </DialogHeader>
      {mode === "key" ? <KeyForm available connected={connected} onSuccess={completed} onCancel={onClose} /> : <DisconnectForm onSuccess={completed} onClose={onClose} />}
    </DialogContent>
  );
}

function DisconnectForm({ onSuccess, onClose }: { onSuccess: () => void; onClose: () => void }) {
  const { saving, error, save } = useGranolaConnectionForm("disconnect", onSuccess);
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="danger" loading={saving} loadingText="Disconnecting…">Disconnect</Button>
      </DialogFooter>
    </form>
  );
}
