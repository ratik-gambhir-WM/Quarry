import { useEffect, useRef, useState } from "react";
import { runtime } from "@quarry/runtime";
import { useUser } from "../../auth/UserProvider";
import { sessionStore } from "../../auth/sessionStore";
import { followProcessFileJob } from "../../data/documents/followProcessFileJob";
import type { GranolaImportContent } from "../../contracts/granola";
import { granolaError } from "./granolaErrors";

type ImportState =
  | { status: "idle" }
  | { status: "submitting" }
  | { status: "processing"; reconnecting: boolean }
  | { status: "imported" | "alreadyImported" }
  | { status: "failed"; error: ReturnType<typeof granolaError> };

export function useGranolaImport(dealId: string) {
  const { generation } = useUser();
  const [state, setState] = useState<ImportState>({ status: "idle" });
  const lifetime = useRef(0);
  const busy = useRef(false);
  const stop = useRef(() => {});
  useEffect(() => {
    lifetime.current++;
    return () => { lifetime.current++; stop.current(); };
  }, [dealId, generation]);
  async function importNote(noteId: string, content: GranolaImportContent) {
    if (busy.current || sessionStore.getSnapshot().generation !== generation) return;
    busy.current = true;
    const attempt = lifetime.current;
    const current = () => attempt === lifetime.current && sessionStore.getSnapshot().generation === generation;
    setState({ status: "submitting" });
    try {
      const api = await runtime.api.granola();
      if (!current()) return;
      const result = await api.importGranolaNote(dealId, noteId, content);
      if (!current()) return;
      if ("fileId" in result) { setState({ status: "alreadyImported" }); return; }
      setState({ status: "processing", reconnecting: false });
      const cleanup = followProcessFileJob(runtime.api, result.jobId, {
        isCurrent: current,
        onReconnect: () => setState({ status: "processing", reconnecting: true }),
        onEvent: (event) => {
          if (event.status === "completed" || event.status === "skipped") {
            setState({ status: event.status === "skipped" ? "alreadyImported" : "imported" });
          } else if (event.status === "failed") {
            busy.current = false;
            setState({ status: "failed", error: granolaError(new Error(event.error || "Document processing failed.")) });
          } else setState({ status: "processing", reconnecting: false });
        },
      });
      if (current()) stop.current = cleanup;
      else cleanup();
    } catch (cause) {
      if (current()) { busy.current = false; setState({ status: "failed", error: granolaError(cause) }); }
    }
  }
  return { state, importNote };
}
