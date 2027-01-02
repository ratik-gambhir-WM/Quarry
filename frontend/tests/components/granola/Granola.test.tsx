// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { UserProvider } from "@/auth/UserProvider";
import { sessionStore } from "@/auth/sessionStore";
import { testSession } from "@/test/fixtures/auth";
import { testDeal } from "@/test/fixtures/deals";
import { workspaceDeals } from "@/fixtures/workspace/portfolio";
import { GranolaConnectionCard } from "@/components/granola/GranolaConnectionCard";
import { GranolaDealPanel } from "@/components/granola/GranolaDealPanel";
import type { GranolaConnectionStatus, ProcessFileJobEventHandlers } from "@/contracts/quarryApi";
import type { WorkspaceDeal } from "@/data/workspace";

const { api, subscribe } = vi.hoisted(() => ({
  api: { getGranolaConnection: vi.fn(), connectGranola: vi.fn(), disconnectGranola: vi.fn(), listGranolaNotes: vi.fn(), importGranolaNote: vi.fn() },
  subscribe: vi.fn(),
}));
vi.mock("@quarry/runtime", () => ({ runtime: { api: { granola: async () => api, subscribeToProcessFileJob: subscribe } } }));
const animationDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "animate");
beforeAll(() => { Reflect.deleteProperty(Element.prototype, "animate"); });
afterAll(() => { if (animationDescriptor) Object.defineProperty(Element.prototype, "animate", animationDescriptor); });
const connected = { available: true, connected: true, connectedAt: "2026-12-30T12:00:00Z" };
const disconnected = { available: true, connected: false, connectedAt: null };
const firstNote = { id: "note-one", title: "Meeting summary", ownerName: "Alex", createdAt: "2026-12-30T12:00:00Z" };
let events: ProcessFileJobEventHandlers;
let stop: ReturnType<typeof vi.fn>;
const savedDeal = (): WorkspaceDeal => ({ ...workspaceDeals[0], persisted: testDeal(), room: { ...workspaceDeals[0].room, id: "DEAL-000184" } });
function mount(content: React.ReactNode) {
  return render(<MemoryRouter><UserProvider>{content}</UserProvider></MemoryRouter>);
}
async function openImport() {
  mount(<GranolaDealPanel deal={savedDeal()} />);
  await userEvent.click(await screen.findByRole("button", { name: "Import from Granola" }));
  await userEvent.click(await screen.findByRole("radio", { name: /Meeting summary/ }));
}
function rejected(status: number, message = "Granola request failed") { return Object.assign(new Error(message), { status }); }
beforeEach(() => {
  vi.resetAllMocks();
  sessionStore.set(testSession);
  api.getGranolaConnection.mockResolvedValue(connected);
  api.connectGranola.mockResolvedValue(connected);
  api.disconnectGranola.mockResolvedValue(undefined);
  api.listGranolaNotes.mockResolvedValue({ items: [firstNote], nextCursor: null });
  api.importGranolaNote.mockResolvedValue({ jobId: "job", filename: "meeting.md" });
  stop = vi.fn();
  subscribe.mockImplementation((_id, handlers) => { events = handlers; return stop; });
});
afterEach(() => { cleanup(); sessionStore.set(null); vi.useRealTimers(); });

it("shows loading, unavailable and error states with retry", async () => {
  let resolve = (_value: GranolaConnectionStatus) => {};
  api.getGranolaConnection.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  mount(<GranolaConnectionCard />);
  expect(screen.getByText("Checking connection…")).toBeTruthy();
  await vi.waitFor(() => expect(api.getGranolaConnection).toHaveBeenCalledOnce());
  await act(async () => resolve({ ...disconnected, available: false }));
  expect(screen.getByText("Unavailable")).toBeTruthy();
  const field = screen.getByLabelText("Personal API key");
  expect(field).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Connect Granola" })).toHaveProperty("disabled", true);
  const form = field.closest("form");
  if (!form) throw new Error("Missing Granola connection form");
  fireEvent.submit(form);
  expect(api.connectGranola).not.toHaveBeenCalled();
  api.getGranolaConnection.mockRejectedValueOnce(new Error("Temporarily unavailable"));
  await userEvent.click(screen.getByRole("button", { name: "Retry connection" }));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Temporarily unavailable");
  await userEvent.click(screen.getByRole("button", { name: "Retry connection" }));
  expect(await screen.findByText("Connected")).toBeTruthy();
});

it("connects directly from the card, retains rejected keys and clears them on success", async () => {
  api.getGranolaConnection.mockResolvedValue(disconnected);
  mount(<GranolaConnectionCard />);
  const field = await screen.findByLabelText("Personal API key");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(field).toHaveProperty("type", "password");
  expect(screen.getByPlaceholderText("Paste your Granola API key")).toBe(field);
  expect(screen.getByRole("button", { name: "Connect Granola" })).toHaveProperty("disabled", true);
  expect(screen.getByText(/stores your key encrypted/)).toBeTruthy();
  api.connectGranola.mockRejectedValueOnce(rejected(400, "Key rejected"));
  await userEvent.type(field, "test-private-key");
  await userEvent.click(screen.getByRole("button", { name: "Connect Granola" }));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("Key rejected"));
  expect(field).toHaveProperty("value", "test-private-key");
  await userEvent.clear(field);
  await userEvent.type(field, "test-new-key");
  const save = screen.getByRole("button", { name: "Connect Granola" });
  fireEvent.click(save);
  fireEvent.click(save);
  expect(await screen.findByText("Connected")).toBeTruthy();
  expect(api.connectGranola).toHaveBeenCalledTimes(2);
  expect(api.connectGranola).toHaveBeenLastCalledWith("test-new-key");
  expect(screen.queryByLabelText("Personal API key")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Replace key" }));
  expect(JSON.stringify(localStorage)).not.toContain("test-new-key");
  expect(JSON.stringify(sessionStorage)).not.toContain("test-new-key");
  expect(location.href).not.toContain("test-new-key");
});

it("retains the existing connection after failed replacement and confirms disconnect", async () => {
  mount(<GranolaConnectionCard />);
  await userEvent.click(await screen.findByRole("button", { name: "Replace key" }));
  api.connectGranola.mockRejectedValueOnce(rejected(400));
  await userEvent.type(screen.getByLabelText("Personal API key"), "replacement");
  await userEvent.click(screen.getByRole("button", { name: "Save key" }));
  await screen.findByRole("alert");
  expect(screen.getByText("Connected")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Disconnect Granola" }));
  expect(screen.getByText(/already imported into deals will stay/)).toBeTruthy();
  expect(api.disconnectGranola).not.toHaveBeenCalled();
  api.getGranolaConnection.mockResolvedValue(disconnected);
  await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  expect(await screen.findByText("Not connected")).toBeTruthy();
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Personal API key")));
});

it("clears the form on sign-out and ignores a late connection response", async () => {
  mount(<GranolaConnectionCard />);
  await userEvent.click(await screen.findByRole("button", { name: "Replace key" }));
  await userEvent.type(screen.getByLabelText("Personal API key"), "private");
  let resolve = (_value: GranolaConnectionStatus) => {};
  api.connectGranola.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  await userEvent.click(screen.getByRole("button", { name: "Save key" }));
  act(() => sessionStore.set(null));
  expect(screen.queryByRole("dialog")).toBeNull();
  await act(async () => resolve(connected));
  expect(api.getGranolaConnection).toHaveBeenCalledOnce();
});

it("hides the panel for demos and the import action without upload permission", async () => {
  const view = mount(<GranolaDealPanel deal={workspaceDeals[0]} />);
  expect(screen.queryByRole("region", { name: "Granola notes" })).toBeNull();
  expect(api.getGranolaConnection).not.toHaveBeenCalled();
  const deal = savedDeal();
  const noUpload = testDeal({ archivedAt: "2026-12-30T12:00:00Z" });
  view.rerender(<MemoryRouter><UserProvider><GranolaDealPanel deal={{ ...deal, persisted: noUpload }} /></UserProvider></MemoryRouter>);
  expect(await screen.findByText(/need upload permission/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Import from Granola" })).toBeNull();
});

it("links disconnected users to the Integrations tab", async () => {
  api.getGranolaConnection.mockResolvedValue(disconnected);
  mount(<GranolaDealPanel deal={savedDeal()} />);
  expect(await screen.findByRole("link", { name: "Connect Granola" })).toHaveProperty("href", expect.stringContaining("/hub/account?tab=integrations"));
});

it("lists notes inline, pages without duplicates, and confirms the selected note", async () => {
  api.listGranolaNotes.mockResolvedValueOnce({ items: [firstNote], nextCursor: "cursor" }).mockResolvedValueOnce({ items: [firstNote, { ...firstNote, id: "two", title: null, ownerName: null }], nextCursor: null });
  mount(<GranolaDealPanel deal={savedDeal()} showNotes />);
  await screen.findByRole("button", { name: /Meeting summary/ });
  await userEvent.click(screen.getByRole("button", { name: "Show more notes" }));
  expect(await screen.findByText("Untitled note")).toBeTruthy();
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(api.listGranolaNotes).toHaveBeenLastCalledWith("cursor");
  const row = screen.getByRole("button", { name: /Untitled note/ });
  await userEvent.click(row);
  expect(within(screen.getByRole("dialog")).getByText("Untitled note")).toBeTruthy();
  expect(screen.getByText(/sent to OpenAI/)).toBeTruthy();
  expect(api.importGranolaNote).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await vi.waitFor(() => expect(document.activeElement).toBe(row));
});

it("reveals already loaded notes before requesting another page", async () => {
  const items = Array.from({ length: 16 }, (_, index) => ({ ...firstNote, id: `note-${index}`, title: `Meeting ${index}` }));
  api.listGranolaNotes.mockResolvedValueOnce({ items, nextCursor: "cursor" }).mockResolvedValueOnce({ items: [{ ...firstNote, id: "last" }], nextCursor: null });
  mount(<GranolaDealPanel deal={savedDeal()} showNotes />);
  const more = await screen.findByRole("button", { name: "Show more notes" });
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  await userEvent.click(more);
  expect(screen.getAllByRole("listitem")).toHaveLength(15);
  expect(api.listGranolaNotes).toHaveBeenCalledOnce();
  await userEvent.click(more);
  await vi.waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(17));
  expect(screen.queryByRole("button", { name: "Show more notes" })).toBeNull();
});

it.each([true, false])("replaces connection-owned notes and dialogs when the key changes (inline: %s)", async (showNotes) => {
  mount(<GranolaDealPanel deal={savedDeal()} showNotes={showNotes} />);
  if (showNotes) {
    await userEvent.click(await screen.findByRole("button", { name: /Meeting summary/ }));
  } else {
    await userEvent.click(await screen.findByRole("button", { name: "Import from Granola" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Meeting summary/ }));
  }
  await userEvent.click(screen.getByRole("button", { name: "Import summary" }));
  await vi.waitFor(() => expect(subscribe).toHaveBeenCalledOnce());
  const previousEvents = events;
  const nextNote = { ...firstNote, id: "new-note", title: "New account meeting" };
  api.getGranolaConnection.mockResolvedValue({ ...connected, connectedAt: "2027-01-02T12:00:00Z" });
  api.listGranolaNotes.mockResolvedValue({ items: [nextNote], nextCursor: null });
  act(() => window.dispatchEvent(new Event("focus")));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(stop).toHaveBeenCalledOnce();
  act(() => previousEvents.onEvent({ status: "completed", jobId: "job", filename: "meeting.md" }));
  if (!showNotes) await userEvent.click(screen.getByRole("button", { name: "Import from Granola" }));
  expect(await screen.findByText("New account meeting")).toBeTruthy();
  expect(screen.queryByText("Meeting summary")).toBeNull();
  expect(screen.queryByRole("link", { name: "Open Data Room" })).toBeNull();
  expect(api.listGranolaNotes).toHaveBeenCalledTimes(2);
});

it("ignores a previous connection's late note response and preserves notes on unchanged status", async () => {
  let finishOldPage = (_value: { items: typeof firstNote[]; nextCursor: null }) => {};
  api.listGranolaNotes.mockImplementationOnce(() => new Promise((resolve) => { finishOldPage = resolve; }));
  mount(<GranolaDealPanel deal={savedDeal()} showNotes />);
  await vi.waitFor(() => expect(api.listGranolaNotes).toHaveBeenCalledOnce());
  api.getGranolaConnection.mockResolvedValue({ ...connected, connectedAt: "2027-01-02T12:00:00Z" });
  api.listGranolaNotes.mockResolvedValue({ items: [{ ...firstNote, id: "new", title: "New meeting" }], nextCursor: null });
  act(() => window.dispatchEvent(new Event("focus")));
  const row = await screen.findByRole("button", { name: /New meeting/ });
  await act(async () => finishOldPage({ items: [firstNote], nextCursor: null }));
  expect(screen.queryByText("Meeting summary")).toBeNull();
  row.focus();
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(api.getGranolaConnection).toHaveBeenCalledTimes(3);
  expect(api.listGranolaNotes).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(row);
});

it.each([400, 503])("retries note paging after %s with the appropriate cursor", async (status) => {
  const nextNote = { ...firstNote, id: "new", title: "Next meeting" };
  api.listGranolaNotes
    .mockResolvedValueOnce({ items: [firstNote], nextCursor: "cursor" })
    .mockRejectedValueOnce(rejected(status))
    .mockResolvedValueOnce({ items: [nextNote], nextCursor: null });
  mount(<GranolaDealPanel deal={savedDeal()} showNotes />);
  await userEvent.click(await screen.findByRole("button", { name: "Show more notes" }));
  const alert = await screen.findByRole("alert");
  if (status === 400) {
    expect(alert.textContent).toContain("restart browsing");
    expect(alert.textContent).not.toContain("API key");
  }
  expect(screen.getByText("Meeting summary")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Retry notes" }));
  expect(await screen.findByText("Next meeting")).toBeTruthy();
  expect(api.listGranolaNotes).toHaveBeenNthCalledWith(2, "cursor");
  expect(api.listGranolaNotes).toHaveBeenLastCalledWith(status === 400 ? undefined : "cursor");
  expect(!!screen.queryByText("Meeting summary")).toBe(status !== 400);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows finished-summary guidance for an empty list and retries note errors", async () => {
  api.listGranolaNotes.mockRejectedValueOnce(rejected(503));
  mount(<GranolaDealPanel deal={savedDeal()} showNotes />);
  await screen.findByRole("alert");
  api.listGranolaNotes.mockResolvedValueOnce({ items: [], nextCursor: null });
  await userEvent.click(screen.getByRole("button", { name: "Retry notes" }));
  expect(await screen.findByText(/Only notes with a finished Granola summary/)).toBeTruthy();
});

it("prevents duplicate imports, reconnects jobs without resubmitting and links the Data Room", async () => {
  await openImport();
  const button = screen.getByRole("button", { name: "Import summary" });
  fireEvent.click(button); fireEvent.click(button);
  await vi.waitFor(() => expect(subscribe).toHaveBeenCalledOnce());
  expect(api.importGranolaNote).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/accepted import continues/)).toBeTruthy();
  const stale = events;
  act(() => events.onConnectionError?.());
  expect(stop).toHaveBeenCalledOnce();
  expect(screen.getByText("Connection interrupted. Reconnecting…")).toBeTruthy();
  await vi.waitFor(() => expect(subscribe).toHaveBeenCalledTimes(2), { timeout: 2000 });
  act(() => stale.onEvent({ status: "completed", jobId: "job", filename: "meeting.md" }));
  expect(screen.queryByRole("link", { name: "Open Data Room" })).toBeNull();
  act(() => events.onEvent({ status: "completed", jobId: "job", filename: "meeting.md" }));
  expect(screen.getByRole("link", { name: "Open Data Room" })).toHaveProperty("href", expect.stringContaining("/hub/deals/DEAL-000184/data-room"));
});

it.each(["existing", "failed"])("handles %s imports and retries the same note", async (kind) => {
  if (kind === "existing") api.importGranolaNote.mockResolvedValueOnce({ fileId: "file" });
  await openImport();
  await userEvent.click(screen.getByRole("button", { name: "Import summary" }));
  if (kind === "existing") {
    expect(await screen.findByText(/already imported/)).toBeTruthy();
    expect(subscribe).not.toHaveBeenCalled();
  } else {
    await vi.waitFor(() => expect(subscribe).toHaveBeenCalledOnce());
    act(() => events.onEvent({ status: "failed", jobId: "job", filename: "meeting.md", error: "Processing failed" }));
    expect(screen.getByRole("alert").textContent).toContain("Processing failed");
    await userEvent.click(screen.getByRole("button", { name: "Retry import" }));
    expect(api.importGranolaNote).toHaveBeenCalledTimes(2);
  }
});

it.each([403,404,409,503])("offers a useful next step for import error %s", async (status) => {
  api.importGranolaNote.mockRejectedValueOnce(rejected(status));
  await openImport();
  await userEvent.click(screen.getByRole("button", { name: "Import summary" }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toMatch(/Access was denied|Choose another note|replace your key|Try again when Granola/);
  if (status === 409) expect(screen.getByRole("link", { name: "Open integration settings" })).toBeTruthy();
  expect(sessionStore.getSnapshot().session).toBeTruthy();
});

it("stops following on close and ignores late admissions after the deal changes", async () => {
  await openImport();
  await userEvent.click(screen.getByRole("button", { name: "Import summary" }));
  await vi.waitFor(() => expect(subscribe).toHaveBeenCalledOnce());
  await userEvent.keyboard("{Escape}");
  expect(stop).toHaveBeenCalledOnce();
  cleanup();
  let resolve = (_value: { jobId: string; filename: string }) => {};
  api.importGranolaNote.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  await openImport();
  await userEvent.click(screen.getByRole("button", { name: "Import summary" }));
  cleanup();
  mount(<GranolaDealPanel deal={{ ...savedDeal(), room: { ...savedDeal().room, id: "different" } }} />);
  await act(async () => resolve({ jobId: "late", filename: "meeting.md" }));
  expect(subscribe).toHaveBeenCalledTimes(1);
});


it("imports a raw transcript only after explicit selection and sharing disclosure", async () => {
  await openImport();
  await userEvent.click(screen.getByRole("radio", { name: "Raw transcript" }));
  expect(screen.getByText(/speaker details and available timestamps/)).toBeTruthy();
  expect(screen.getByText(/raw transcript, speaker details, timestamps/)).toHaveProperty("textContent", expect.stringContaining("visible to everyone"));
  await userEvent.click(screen.getByRole("button", { name: "Import transcript" }));
  expect(api.importGranolaNote).toHaveBeenCalledWith("DEAL-000184", "note-one", "transcript");
  await vi.waitFor(() => expect(subscribe).toHaveBeenCalledOnce());
  act(() => events.onEvent({ status: "completed", jobId: "job", filename: "transcript.md" }));
  expect(screen.getByText(/Transcript imported/)).toBeTruthy();
});

it("ignores late note responses and stops an active stream on sign-out", async () => {
  let resolve = (_value: { items: typeof firstNote[]; nextCursor: null }) => {};
  api.listGranolaNotes.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  mount(<GranolaDealPanel deal={savedDeal()} showNotes />);
  await vi.waitFor(() => expect(api.listGranolaNotes).toHaveBeenCalledOnce());
  act(() => sessionStore.set(null));
  await act(async () => resolve({ items: [firstNote], nextCursor: null }));
  expect(screen.queryByText("Meeting summary")).toBeNull();
  cleanup();
  act(() => sessionStore.set(testSession));
  await openImport();
  await userEvent.click(screen.getByRole("button", { name: "Import summary" }));
  await vi.waitFor(() => expect(subscribe).toHaveBeenCalledOnce());
  act(() => sessionStore.set(null));
  expect(stop).toHaveBeenCalledOnce();
  act(() => events.onEvent({ status: "completed", jobId: "job", filename: "transcript.md" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});


it("allows disconnecting a stored connection while the feature is unavailable", async () => {
  api.getGranolaConnection.mockResolvedValue({ ...connected, available: false });
  mount(<GranolaConnectionCard />);
  await userEvent.click(await screen.findByRole("button", { name: "Disconnect Granola" }));
  await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  expect(api.disconnectGranola).toHaveBeenCalledOnce();
});


it("uses the successful connection response and ignores an older status read", async () => {
  mount(<GranolaConnectionCard />);
  await userEvent.click(await screen.findByRole("button", { name: "Replace key" }));
  let finishStatus = (_value: GranolaConnectionStatus) => {};
  api.getGranolaConnection.mockImplementationOnce(() => new Promise((done) => { finishStatus = done; }));
  act(() => window.dispatchEvent(new Event("focus")));
  await vi.waitFor(() => expect(api.getGranolaConnection).toHaveBeenCalledTimes(2));
  await userEvent.type(screen.getByLabelText("Personal API key"), "new-key");
  await userEvent.click(screen.getByRole("button", { name: "Save key" }));
  expect(await screen.findByText("Connected")).toBeTruthy();
  await act(async () => finishStatus(disconnected));
  expect(screen.getByText("Connected")).toBeTruthy();
  expect(api.getGranolaConnection).toHaveBeenCalledTimes(2);
});


it("clears an inline key after sign-out and ignores a late connect response", async () => {
  api.getGranolaConnection.mockResolvedValue(disconnected);
  mount(<GranolaConnectionCard />);
  await userEvent.type(await screen.findByLabelText("Personal API key"), "private-inline-key");
  let resolve = (_value: GranolaConnectionStatus) => {};
  api.connectGranola.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  await userEvent.click(screen.getByRole("button", { name: "Connect Granola" }));
  act(() => sessionStore.set(null));
  expect(screen.queryByLabelText("Personal API key")).toBeNull();
  await act(async () => resolve(connected));
  expect(screen.queryByText("Connected")).toBeNull();
});
