// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UserProvider } from "@/auth/UserProvider";
import { sessionStore } from "@/auth/sessionStore";
import { WorkspaceProvider } from "@/app/WorkspaceProvider";
import { AccountPage } from "@/pages/AccountPage";
import { testSession } from "@/test/fixtures/auth";
const { logout, getGranolaConnection } = vi.hoisted(() => ({ logout: vi.fn(), getGranolaConnection: vi.fn() }));
vi.mock("@quarry/runtime", () => ({
  runtime: {
    api: { logout, granola: async () => ({ getGranolaConnection }), listDeals: vi.fn().mockResolvedValue([]) },
    platform: {},
    target: "web",
  },
}));
afterEach(() => {
  cleanup();
  sessionStore.set(null);
});
beforeEach(() => {
  logout.mockResolvedValue(undefined);
  getGranolaConnection.mockResolvedValue({ available: true, connected: false, connectedAt: null });
  sessionStore.set(testSession);
});
it("shows the verified profile and signs out", async () => {
  render(
    <MemoryRouter>
      <UserProvider>
        <WorkspaceProvider dataSource="api">
          <AccountPage />
        </WorkspaceProvider>
      </UserProvider>
    </MemoryRouter>,
  );
  expect(screen.getByText("Alex Morgan")).toBeTruthy();
  expect(screen.getByText("analyst@example.com")).toBeTruthy();
  expect(screen.queryByText("API key")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await vi.waitFor(() => expect(sessionStore.getSnapshot().session).toBeNull());
  expect(logout).toHaveBeenCalledTimes(1);
});

it("loads Granola on the Integrations tab and keeps writing preferences local across tabs", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <UserProvider>
        <WorkspaceProvider dataSource="api">
          <AccountPage />
        </WorkspaceProvider>
      </UserProvider>
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("tab", { name: "Integrations" }));
  expect(screen.getByRole("heading", { name: "Krisp" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Granola" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Connect Krisp" })).toHaveProperty("disabled", true);
  await vi.waitFor(() => expect(screen.getAllByText("Not connected")).toHaveLength(2));
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.type(screen.getByLabelText("Personal API key"), "unsaved-personal-key");
  await user.click(screen.getByRole("tab", { name: "AI writing style" }));
  await user.type(screen.getByLabelText("Custom instructions"), "Use short paragraphs.");
  await user.click(screen.getByRole("combobox", { name: "Tone" }));
  await user.click(screen.getByRole("option", { name: "Direct" }));
  await user.click(screen.getByRole("tab", { name: "Integrations" }));
  expect(await screen.findByLabelText("Personal API key")).toHaveProperty("value", "");
  await user.click(screen.getByRole("tab", { name: "Profile" }));
  await user.click(screen.getByRole("tab", { name: "AI writing style" }));
  expect(screen.getByLabelText("Custom instructions")).toHaveProperty("value", "Use short paragraphs.");
  expect(screen.getByRole("combobox", { name: "Tone" }).textContent).toContain("Direct");
  await user.click(screen.getByRole("button", { name: "Reset preferences" }));
  expect(screen.getByLabelText("Custom instructions")).toHaveProperty("value", "");
  expect(screen.getByRole("combobox", { name: "Tone" }).textContent).toContain("Professional");
});


it("opens Integrations directly from its query parameter", async () => {
  render(<MemoryRouter initialEntries={["/hub/account?tab=integrations"]}><UserProvider><WorkspaceProvider dataSource="api"><AccountPage /></WorkspaceProvider></UserProvider></MemoryRouter>);
  expect(screen.getByRole("tab", { name: "Integrations", selected: true })).toBeTruthy();
  await vi.waitFor(() => expect(screen.getAllByText("Not connected")).toHaveLength(2));
});
