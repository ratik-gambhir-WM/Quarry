// @vitest-environment happy-dom

import { cleanup, render as renderUI, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { WorkspaceSidebarProvider, WorkspaceSidebarToggle } from "@/components/hub/workspaceSidebarState";
import { DataRoomExplorer } from "@/components/data-room/DataRoomExplorer";
import { buildStoredDocumentNodes, type DataRoomTreeNode } from "@/data/dataRoom";

afterEach(cleanup);

function render(ui: ReactNode) {
  return renderUI(<WorkspaceSidebarProvider>{ui}<main><WorkspaceSidebarToggle /></main></WorkspaceSidebarProvider>);
}

function CurrentLocation() {
  const location = useLocation();
  return <output aria-label="Current location">{location.pathname} {location.state?.email}</output>;
}

describe("DataRoomExplorer", () => {
  it("distinguishes same-name local files by source and path and selects their original identities", async () => {
    const user = userEvent.setup();
    const onSelectFile = vi.fn();
    const localFiles: DataRoomTreeNode[] = ["Finance", "Legal"].map((folder) => ({
      id: folder,
      kind: "folder",
      name: folder,
      children: [{ id: `${folder}/report.pdf`, kind: "pdf", name: "report.pdf", relativePath: `${folder}/report.pdf` }],
    }));
    const storedFiles = buildStoredDocumentNodes([{ displayName: "report.pdf", fileId: "report" }]);
    render(
      <MemoryRouter>
        <DataRoomExplorer dealId="project-alpha" dealName="Project Alpha" nodes={[...storedFiles, ...localFiles]} onSelectFile={onSelectFile} onShowFiles={vi.fn()} />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Uncategorized" }));
    for (const [index, folder] of ["Finance", "Legal"].entries()) {
      const file = screen.getByRole("button", { name: "report.pdf", description: new RegExp(`Local · ${folder}/report\\.pdf`) });
      expect(file.getAttribute("aria-description")).toBe(`Local · ${folder}/report.pdf`);
      expect(file.getAttribute("title")).toContain(`${folder}/report.pdf`);
      await user.click(file);
      expect(onSelectFile).toHaveBeenLastCalledWith(localFiles[index].children?.[0]);
    }
    const storedFile = screen.getByRole("button", { name: "report.pdf", description: /Saved documents/ });
    expect(storedFile.getAttribute("title")).not.toContain("stored-document:");
    await user.click(storedFile);
    expect(onSelectFile).toHaveBeenLastCalledWith(storedFiles[0].children?.[0]);
  });

  it("retains category expansion and selection after collapsing and expanding the sidebar", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <DataRoomExplorer dealId="project-alpha" dealName="Project Alpha" nodes={buildStoredDocumentNodes([{ displayName: "notes.pdf", fileId: "notes" }])} selectedFilePath="stored-document:notes" onSelectFile={vi.fn()} onShowFiles={vi.fn()} />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Uncategorized" }));
    const file = screen.getByRole("button", { name: "notes.pdf" });
    await user.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.queryByRole("button", { name: "notes.pdf" })).toBeNull();
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    expand.focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.getByRole("button", { name: "Uncategorized" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "notes.pdf" })).toBe(file);
    expect(file.getAttribute("aria-current")).toBe("true");
  });

  it("groups files by category, expands independently, and selects original file identities", async () => {
    const onSelectFile = vi.fn();
    const onShowFiles = vi.fn();
    const onUploadNewFile = vi.fn();
    const nodes = buildStoredDocumentNodes([
      { displayName: "scope.docx", fileId: "scope", classification: { primaryCategoryId: "deal_administration_scope", secondaryCategoryId: null, textTruncated: false } },
      { displayName: "roadmap.pdf", fileId: "roadmap", classification: { primaryCategoryId: "product_portfolio_roadmap", secondaryCategoryId: null, textTruncated: false } },
      { displayName: "notes.pdf", fileId: "notes" },
    ]);
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <DataRoomExplorer
          dealId="project-alpha"
          dealName="Project Alpha"
          nodes={nodes}
          onSelectFile={onSelectFile}
          onShowFiles={onShowFiles}
          onUploadNewFile={onUploadNewFile}
          selectedFilePath="stored-document:scope"
        />
      </MemoryRouter>,
    );
    const scope = screen.getByRole("button", { name: "Deal Administration & Scope" });
    const roadmap = screen.getByRole("button", { name: "Product Portfolio & Roadmap" });
    expect(scope.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "scope.docx" })).toBeNull();
    await user.click(scope);
    await user.click(roadmap);
    const file = screen.getByRole("button", { name: "scope.docx" });
    expect(file.getAttribute("aria-current")).toBe("true");
    await user.click(file);
    expect(onSelectFile).toHaveBeenCalledWith(nodes[0].children?.[0]);
    await user.click(screen.getByRole("button", { name: "Upload files" }));
    expect(onUploadNewFile).toHaveBeenCalledTimes(1);
    expect(scope.getAttribute("aria-expanded")).toBe("true");
    scope.focus();
    await user.keyboard("{Enter}");
    expect(scope.getAttribute("aria-expanded")).toBe("false");
    expect(roadmap.getAttribute("aria-expanded")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Uncategorized" }));
    expect(screen.getByRole("button", { name: "notes.pdf" })).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "All files" }));
    expect(onShowFiles).toHaveBeenCalledTimes(1);
  });
  it("switches only sidebar views, retains folders, and navigates through Deal Room links", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/hub/deals/project-alpha/data-room"]}>
        <DataRoomExplorer
          dealId="project-alpha"
          dealName="Project Alpha"
          navigationState={{ email: "analyst@example.com" }}
          nodes={buildStoredDocumentNodes([{ displayName: "notes.pdf", fileId: "notes" }])}
          onSelectFile={vi.fn()}
          onShowFiles={vi.fn()}
        />
        <CurrentLocation />
      </MemoryRouter>,
    );
    const dataTab = screen.getByRole("tab", { name: "Data Room" });
    const dealTab = screen.getByRole("tab", { name: "Deal Room" });
    expect(dataTab.getAttribute("aria-selected")).toBe("true");
    expect(dataTab.querySelector("svg")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Uncategorized" }));
    await user.click(dealTab);
    expect(screen.queryByRole("navigation", { name: "Data room files" })).toBeNull();
    expect(screen.getByLabelText("Current location").textContent?.trim()).toBe("/hub/deals/project-alpha/data-room");
    const currentLink = screen.getByRole("link", { name: "Data Room" });
    expect(currentLink.getAttribute("aria-disabled")).toBe("true");
    await user.click(currentLink);
    expect(screen.getByLabelText("Current location").textContent?.trim()).toBe("/hub/deals/project-alpha/data-room");
    expect(screen.getByRole("link", { name: "Deal Room" }).getAttribute("href")).toBe("/hub/deals/project-alpha");
    expect(screen.getByRole("link", { name: "Deliverable" }).getAttribute("href")).toBe("/hub/deals/project-alpha/deliverables");
    dealTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(dataTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(dataTab);
    expect(screen.getByRole("button", { name: "Uncategorized" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "notes.pdf" })).not.toBeNull();
    await user.keyboard("{ArrowLeft}");
    await user.click(screen.getByRole("link", { name: "Analysis" }));
    expect(screen.getByLabelText("Current location").textContent).toBe("/hub/deals/project-alpha/analysis analyst@example.com");
  });

  it("returns to app home and hides the home control while collapsed", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/hub/deals/project-alpha/data-room"]}>
        <DataRoomExplorer
          dealId="project-alpha"
          dealName="Project Alpha"
          navigationState={{ email: "analyst@example.com" }}
          nodes={[]}
          onSelectFile={vi.fn()}
          onShowFiles={vi.fn()}
        />
        <CurrentLocation />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Go to home page" }).getAttribute("href")).toBe("/hub");
    await user.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.queryByRole("link", { name: "Go to home page" })).toBeNull();
    expect(screen.queryByRole("tablist", { name: "Sidebar views" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Expand sidebar" }));
    await user.click(screen.getByRole("link", { name: "Go to home page" }));
    expect(screen.getByLabelText("Current location").textContent).toBe("/hub analyst@example.com");
  });

});
