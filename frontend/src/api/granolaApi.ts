import type { GranolaApi } from "../contracts/granola";
import type { NotebookTransport } from "./notebookApi";

/** Use private JSON transport: keys and meeting data must stay out of activity details. */
export function createGranolaApi(request: NotebookTransport["request"]): GranolaApi {
  const root = "/api/v1/connections/granola";
  return {
    getGranolaConnection: () => request("GET", root),
    connectGranola: (apiKey) => request("POST", root, { apiKey }),
    disconnectGranola: () => request("DELETE", root),
    listGranolaNotes: (cursor) => request(
      "GET",
      `${root}/notes${cursor === undefined ? "" : `?${new URLSearchParams({ cursor })}`}`,
    ),
    importGranolaNote: (dealId, noteId, content) => request(
      "POST",
      `/api/v1/deals/${encodeURIComponent(dealId)}/granola/import`,
      { noteId, ...(content ? { content } : {}) },
    ),
  };
}
