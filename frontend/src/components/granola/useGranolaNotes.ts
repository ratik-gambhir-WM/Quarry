import { useCallback, useEffect, useRef, useState } from "react";
import { runtime } from "@quarry/runtime";
import { useUser } from "../../auth/UserProvider";
import { sessionStore } from "../../auth/sessionStore";
import type { GranolaNotesPage } from "../../contracts/granola";
import { granolaError } from "./granolaErrors";

export type GranolaNote = GranolaNotesPage["items"][number];

export function useGranolaNotes() {
  const { generation } = useUser();
  const [page, setPage] = useState<GranolaNotesPage>({ items: [], nextCursor: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ReturnType<typeof granolaError>>();
  const lifetime = useRef(0);
  const busy = useRef(false);
  const load = useCallback(async (cursor: string | undefined, attempt: number) => {
    const current = () => lifetime.current === attempt && sessionStore.getSnapshot().generation === generation;
    try {
      const api = await runtime.api.granola();
      if (!current()) return;
      const next = await api.listGranolaNotes(cursor);
      if (!current()) return;
      setPage((previous) => {
        const seen = new Set(previous.items.map((item) => item.id));
        const items = cursor === undefined ? next.items : [...previous.items, ...next.items.filter((item) => !seen.has(item.id))];
        items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        return { items, nextCursor: next.nextCursor };
      });
      setError(undefined);
    } catch (cause) {
      if (current()) {
        const failure = granolaError(cause);
        if (cursor !== undefined && failure.status === 400) {
          setPage((previous) => ({ ...previous, nextCursor: null }));
          setError({ ...failure, message: "Granola rejected the paging cursor. Retry notes to restart browsing from the beginning." });
        } else setError(failure);
      }
    } finally {
      if (current()) { busy.current = false; setLoading(false); }
    }
  }, [generation]);
  useEffect(() => {
    const attempt = ++lifetime.current;
    busy.current = true;
    void load(undefined, attempt);
    return () => { lifetime.current++; };
  }, [load]);
  function loadMore() {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(undefined);
    void load(page.nextCursor ?? undefined, lifetime.current);
  }
  return { page, loading, error, loadMore };
}
