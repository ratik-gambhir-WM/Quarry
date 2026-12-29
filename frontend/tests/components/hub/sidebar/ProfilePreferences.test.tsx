// @vitest-environment happy-dom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { UserProvider } from "@/auth/UserProvider";
import { sessionStore } from "@/auth/sessionStore";
import { testSession } from "@/test/fixtures/auth";
import { ProfilePreferences } from "@/components/hub/sidebar/ProfilePreferences";

const { logout } = vi.hoisted(() => ({ logout: vi.fn() }));
vi.mock("@quarry/runtime", () => ({ runtime: { api: { logout } } }));

beforeEach(() => {
  logout.mockReset().mockResolvedValue(undefined);
  sessionStore.set(testSession);
});
afterEach(() => {
  cleanup();
  sessionStore.set(null);
});

function renderMenu() {
  render(
    <MemoryRouter initialEntries={[{ pathname: "/hub", state: { email: "analyst@example.com" } }]}>
      <UserProvider>
        <DropdownMenu defaultOpen>
          <ProfilePreferences email="analyst@example.com" navigationState={{ email: "analyst@example.com" }} />
        </DropdownMenu>
        <LocationProbe />
      </UserProvider>
    </MemoryRouter>,
  );
}

describe("ProfilePreferences", () => {
  it("navigates to Settings immediately and preserves workspace navigation state", async () => {
    const user = userEvent.setup();
    renderMenu();
    await user.click(screen.getByRole("menuitem", { name: "Settings" }));
    expect(screen.getByTestId("location").textContent).toBe("/hub/account:analyst@example.com");
  });

  it("shows the verified identity and opens the feedback placeholder from the keyboard", async () => {
    const user = userEvent.setup();
    renderMenu();
    expect(screen.getByText("Alex Morgan")).toBeTruthy();
    expect(screen.getByText("AM")).toBeTruthy();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Settings", "Feedback", "Log out"]);
    screen.getByRole("menuitem", { name: "Feedback" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(await screen.findByText(/Feedback submission is coming soon/)).toBeTruthy();
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Feedback" }));
    expect(logout).not.toHaveBeenCalled();
  });

  it("shows pending feedback, prevents repeated logout, and clears the session", async () => {
    let finishLogout: () => void = () => {};
    logout.mockImplementation(() => new Promise<void>((resolve) => { finishLogout = resolve; }));
    const user = userEvent.setup();
    renderMenu();
    await user.click(screen.getByRole("menuitem", { name: "Log out" }));
    expect(screen.getByRole("status").textContent).toBe("Logging out…");
    await user.click(screen.getByRole("menuitem", { name: "Logging out…" }));
    expect(logout).toHaveBeenCalledTimes(1);
    finishLogout();
    await vi.waitFor(() => expect(sessionStore.getSnapshot().session).toBeNull());
  });
});

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}:{location.state?.email}</output>;
}
