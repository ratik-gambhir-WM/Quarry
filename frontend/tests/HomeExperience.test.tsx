// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveDealsCards } from "@/components/hub/cards/ActiveDealsCards";
import { workspaceDeals } from "@/fixtures/workspace/portfolio";
import { SuggestedContentCard } from "@/components/hub/cards/SuggestedContentCard";
import { useAgentRuntime } from "@/components/chat/AgentRuntime";

const { useWorkspaceMock } = vi.hoisted(() => ({ useWorkspaceMock: vi.fn() }));
vi.mock("@/app/WorkspaceProvider", () => ({ useWorkspace: useWorkspaceMock }));

afterEach(cleanup);

function Destination() {
  const location = useLocation();
  return <output data-testid="destination">{JSON.stringify({ path: location.pathname, state: location.state })}</output>;
}

describe("Home experience", () => {
  it("shows only active deals and opens the selected room with navigation state", async () => {
    const user = userEvent.setup();
    const base = workspaceDeals[0];
    const active = {
      ...base,
      room: { ...base.room, id: "active/deal", name: "Project Current" },
      portfolio: { ...base.portfolio, status: "prepare" as const },
    };
    const stopped = { ...base, portfolio: { ...base.portfolio, status: "pencils_down" as const } };
    const navigationState = { email: "analyst@example.test" };
    useWorkspaceMock.mockReturnValue({
      deals: [base, active, stopped],
      dealsResource: { status: "success", source: "server" },
      navigationState,
    });
    render(<MemoryRouter initialEntries={["/hub"]}><ActiveDealsCards /><Destination /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: `Open ${base.room.name}` })).toBeNull();
    expect(screen.getByText("Prepare")).toBeTruthy();
    expect(screen.getByText("Expected close")).toBeTruthy();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: /View all deals/ }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Open Project Current" }));
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("destination").textContent).toBe(JSON.stringify({ path: "/hub/deals/active%2Fdeal", state: navigationState }));
  });

  it("keeps loading, error and empty states distinct", () => {
    useWorkspaceMock.mockReturnValue({ deals: [], dealsResource: { status: "loading" } });
    const { rerender } = render(<ActiveDealsCards />, { wrapper: MemoryRouter });
    expect(screen.getByRole("status", { name: "Loading active deals" })).toBeTruthy();
    expect(screen.queryByText("No active deals yet")).toBeNull();
    useWorkspaceMock.mockReturnValue({ deals: [], dealsResource: { status: "error" } });
    rerender(<ActiveDealsCards />);
    expect(screen.getByText(/Active deals are unavailable/)).toBeTruthy();
    expect(screen.queryByText("No active deals yet")).toBeNull();
    useWorkspaceMock.mockReturnValue({ deals: [], dealsResource: { status: "success", source: "server" } });
    rerender(<ActiveDealsCards />);
    expect(screen.getByText("No active deals yet")).toBeTruthy();
  });

  it("prefills the runtime once without sending or replacing later edits", () => {
    const runAssistantThread = vi.fn();
    const api = { runAssistantThread, createAssistantThread: vi.fn() };
    const onContextTruncated = vi.fn();
    const { result, rerender } = renderHook(({ initialDraft }) => useAgentRuntime({ api, userEmail: "", onContextTruncated, initialDraft }), { initialProps: { initialDraft: "Review this draft" } });
    expect(result.current.state.draft).toBe("Review this draft");
    expect(result.current.state.messages).toEqual([]);
    expect(runAssistantThread).not.toHaveBeenCalled();
    act(() => result.current.setDraft("My edits"));
    rerender({ initialDraft: "Review this draft" });
    expect(result.current.state.draft).toBe("My edits");
    act(() => result.current.newChat());
    expect(result.current.state.draft).toBe("");
  });

  it("labels samples, avoids inactive file buttons, and supports keyboard tabs", async () => {
    const user = userEvent.setup();
    render(<SuggestedContentCard />);
    expect(screen.getByText("Sample content")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("tab", { name: "Working papers" })).toBeTruthy();
    screen.getByRole("tab", { name: "Recently opened files" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Files to review", selected: true })).toBeTruthy();
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(screen.getByRole("tab", { name: "Files to review" }).id);
  });
});
