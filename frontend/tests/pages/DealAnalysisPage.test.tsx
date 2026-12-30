// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DealAnalysisPage } from "@/pages/deal-room/DealAnalysisPage";
import { workspaceDeals } from "@/fixtures/workspace/portfolio";

vi.mock("@/pages/DealRoomPage", () => ({
  useDealRoom: () => ({ deal: workspaceDeals[0], navigationState: { email: "analyst@example.test" } }),
}));
afterEach(cleanup);

function NavigationProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return <><output aria-label="Location">{location.pathname}{location.search}</output><output aria-label="Navigation state">{JSON.stringify(location.state)}</output><button onClick={() => navigate(-1)}>Back</button><button onClick={() => navigate(1)}>Forward</button></>;
}
function renderAnalysis(search = "") {
  return render(<MemoryRouter initialEntries={[{ pathname: "/hub/deals/project-alpha/analysis", search, state: { email: "analyst@example.test" } }]}>
    <Routes>
      <Route path="/hub/deals/:dealId/analysis" element={<DealAnalysisPage />} />
      <Route path="/hub/deals/:dealId" element={<h1>Deal Room overview</h1>} />
      <Route path="/hub" element={<h1>Workspace home</h1>} />
    </Routes>
    <NavigationProbe />
  </MemoryRouter>);
}

describe("DealAnalysisPage", () => {
  it("opens an inset analysis workspace with three sidebar sections and honest placeholder content", () => {
    const { container } = renderAnalysis();
    expect(screen.getByRole("heading", { name: "Recommended projects" })).toBeTruthy();
    const navigation = screen.getByRole("navigation", { name: "Analysis sections" });
    expect(within(navigation).getAllByRole("button").map((button) => button.textContent)).toEqual(["Recommended projects", "Maturity ratings", "Findings"]);
    expect(screen.getByText("Layout preview")).toBeTruthy();
    expect(screen.getByText(/Analysis data is not connected yet/)).toBeTruthy();
    expect(container.querySelectorAll("main")).toHaveLength(1);
    expect(container.querySelector("[data-workspace-sidebar-replacement] aside")).toBeTruthy();
  });

  it("supports direct entry, section changes, history and the compact section selector", async () => {
    const user = userEvent.setup();
    renderAnalysis("?view=findings&retained=yes");
    expect(screen.getByRole("heading", { name: "Findings" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Maturity ratings" }));
    expect(screen.getByRole("heading", { name: "Maturity ratings" })).toBeTruthy();
    expect(screen.getByLabelText("Location").textContent).toContain("view=maturity&retained=yes");
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Findings" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Forward" }));
    expect(screen.getByRole("heading", { name: "Maturity ratings" })).toBeTruthy();
    await user.click(screen.getByRole("combobox", { name: "Analysis section" }));
    await user.click(screen.getByRole("option", { name: "Recommended projects" }));
    expect(screen.getByRole("heading", { name: "Recommended projects" })).toBeTruthy();
    expect(screen.getByLabelText("Location").textContent).toContain("?retained=yes");
    expect(screen.getByLabelText("Navigation state").textContent).toContain("analyst@example.test");
  });

  it("switches sidebar views without leaving Analysis, and preserves Home and Deal Room navigation", async () => {
    const user = userEvent.setup();
    renderAnalysis("?view=maturity");
    screen.getByRole("tab", { name: "Analysis" }).focus();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Deal Room", selected: true })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Maturity ratings" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Deal Room" }));
    expect(screen.getByRole("heading", { name: "Deal Room overview" })).toBeTruthy();
    expect(screen.getByLabelText("Navigation state").textContent).toContain("analyst@example.test");
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("link", { name: "Go to home page" }));
    expect(screen.getByRole("heading", { name: "Workspace home" })).toBeTruthy();
  });
});
