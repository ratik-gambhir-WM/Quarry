import { afterEach, describe, expect, it, vi } from "vitest";
import { httpQuarryApi, BackendApiError } from "@/api/httpQuarryApi";
import { createTauriQuarryApi } from "@/api/tauriQuarryApi";
import type { GranolaApi } from "@/contracts/quarryApi";
import { sessionStore } from "@/auth/sessionStore";
import { testSession } from "@/test/fixtures/auth";
import { clearActivityLog, getActivityLogEntries } from "@/lib/activityLog";

afterEach(() => { sessionStore.set(null); vi.unstubAllGlobals(); clearActivityLog(); });

const operations: [(a: GranolaApi) => Promise<unknown>, string, string, unknown?][] = [
  [(a) => a.getGranolaConnection(), "GET", "/api/v1/connections/granola"],
  [(a) => a.connectGranola("synthetic-private-key"), "POST", "/api/v1/connections/granola", { apiKey: "synthetic-private-key" }],
  [(a) => a.disconnectGranola(), "DELETE", "/api/v1/connections/granola"],
  [(a) => a.listGranolaNotes(), "GET", "/api/v1/connections/granola/notes"],
  [(a) => a.listGranolaNotes("a+/=?&"), "GET", "/api/v1/connections/granola/notes?cursor=a%2B%2F%3D%3F%26"],
  [(a) => a.importGranolaNote("DEAL /one", "not_1234567890abcd"), "POST", "/api/v1/deals/DEAL%20%2Fone/granola/import", { noteId: "not_1234567890abcd" }],
  [(a) => a.importGranolaNote("DEAL /one", "not_1234567890abcd", "transcript"), "POST", "/api/v1/deals/DEAL%20%2Fone/granola/import", { noteId: "not_1234567890abcd", content: "transcript" }],
];

describe("Granola web and desktop contracts", () => {
  it.each(operations)("preserves paths and payloads for %s", async (operation, method, path, body) => {
    const fetch = vi.fn().mockResolvedValue(new Response(method === "DELETE" ? null : "{}", { status: method === "DELETE" ? 204 : 200 }));
    vi.stubGlobal("fetch", fetch);
    await operation(await httpQuarryApi.granola());
    expect(fetch.mock.calls[0][0]).toBe(path);
    expect(fetch.mock.calls[0][1].method).toBe(method);
    expect(fetch.mock.calls[0][1].body).toBe(body === undefined ? undefined : JSON.stringify(body));
    const transport = { get: vi.fn().mockResolvedValue({}), post: vi.fn().mockResolvedValue({}), delete: vi.fn().mockResolvedValue(undefined), getPdf: vi.fn(), postPowerPoint: vi.fn(), postMultipart: vi.fn(), subscribeJob: vi.fn() };
    await operation(await createTauriQuarryApi(transport).granola());
    const call = method === "GET" ? transport.get : method === "DELETE" ? transport.delete : transport.post;
    expect(call.mock.calls[0]).toEqual(body === undefined ? [path] : [path, body]);
    expect(JSON.stringify(getActivityLogEntries())).not.toContain("synthetic-private-key");
  });

  it.each([400,403,404,409,503])("keeps the Quarry session for Granola failure %s", async (status) => {
    sessionStore.set(testSession);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"error":"Granola failure"}', { status })));
    await expect((await httpQuarryApi.granola()).listGranolaNotes()).rejects.toBeInstanceOf(BackendApiError);
    expect(sessionStore.getSnapshot().session).toEqual(testSession);
  });

  it("preserves job, existing-file, pagination and nullable response shapes", async () => {
    const results = [
      { available: true, connected: false, connectedAt: null },
      { items: [{ id:"not_1234567890abcd", title:null, ownerName:null, createdAt:"2026-12-30T12:00:00Z" }], nextCursor:"next" },
      { jobId:"job", filename:"meeting.md" }, { fileId:"file" },
    ];
    const fetch = vi.fn();
    for (const result of results) fetch.mockResolvedValueOnce(new Response(JSON.stringify(result)));
    vi.stubGlobal("fetch", fetch);
    expect(await (await httpQuarryApi.granola()).getGranolaConnection()).toEqual(results[0]);
    expect(await (await httpQuarryApi.granola()).listGranolaNotes()).toEqual(results[1]);
    expect(await (await httpQuarryApi.granola()).importGranolaNote("DEAL-1", "not_1234567890abcd")).toEqual(results[2]);
    expect(await (await httpQuarryApi.granola()).importGranolaNote("DEAL-1", "not_1234567890abcd")).toEqual(results[3]);
  });
});
