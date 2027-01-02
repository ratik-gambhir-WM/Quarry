import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { runtime } from "@quarry/runtime";
import { sessionStore } from "../../auth/sessionStore";
import { useUser } from "../../auth/UserProvider";
import type { GranolaConnectionStatus } from "../../contracts/granola";
import { granolaError } from "./granolaErrors";
import { createRequestResource } from "../../data/requests/requestResource";

export function useGranolaConnection() {
  const { generation } = useUser();
  const resource = useMemo(() => createRequestResource(async () => {
    const api = await runtime.api.granola();
    if (sessionStore.getSnapshot().generation !== generation) throw new Error("Session changed.");
    return api.getGranolaConnection();
  }, { refreshOnFocus: true }), [generation]);
  const state = useSyncExternalStore(resource.subscribe, resource.getSnapshot, resource.getSnapshot);
  return { state, refresh: resource.refresh, replace: resource.replace };
}

/** Credentials live only in this mounted form, never in connection/catalog state. */
export function useGranolaConnectionForm(mode: "key" | "disconnect", onSuccess: (status?: GranolaConnectionStatus) => void) {
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const active = useRef(false);
  const { generation } = useUser();
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const current = () => active.current && sessionStore.getSnapshot().generation === generation;
  async function save() {
    if (busy.current || !current() || (mode === "key" && !apiKey.trim())) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const api = await runtime.api.granola();
      if (!current()) return;
      let status: GranolaConnectionStatus | undefined;
      if (mode === "key") status = await api.connectGranola(apiKey.trim());
      else await api.disconnectGranola();
      if (!current()) return;
      setApiKey("");
      onSuccess(status);
    } catch (cause) {
      if (current()) setError(granolaError(cause).message);
    } finally {
      if (current()) { busy.current = false; setSaving(false); }
    }
  }
  return { apiKey, setApiKey, saving, error, save };
}
