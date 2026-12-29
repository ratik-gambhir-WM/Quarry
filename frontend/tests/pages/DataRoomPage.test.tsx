import { testDeal } from "@/test/fixtures/deals";
// @vitest-environment happy-dom

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataRoomTreeNode } from "@/data/dataRoom";
import type { DealDataRoom } from "@/data/dataRoomPreview";
import type { DealDocumentSummary } from "@/contracts/quarryApi";
import { workspaceDeals } from "@/fixtures/workspace/portfolio";
import { DataRoomPage } from "@/pages/DataRoomPage";

const {
  listDealDataRoom,
  listDealDocuments,
  previewDealDocument,
  previewModule,
} = vi.hoisted(() => ({
  listDealDataRoom: vi.fn(),
  listDealDocuments: vi.fn(),
  previewDealDocument: vi.fn(),
  previewModule: { loaded: false },
}));

vi.mock("@quarry/runtime", () => ({
  runtime: {
    api: { listDealDataRoom, listDealDocuments, previewDealDocument },
    platform: {},
    target: "web",
  },
}));

vi.mock("@/pages/DealRoomPage", () => ({
  useDealRoom: () => ({
    deal: { ...workspaceDeals[0], persisted: testDeal() },
    deals: workspaceDeals,
    email: "analyst@example.com",
    navigationState: { email: "analyst@example.com" },
  }),
}));

vi.mock("@/components/data-room/FileReviewTable", () => ({
  FileReviewTable: ({
    onSelectFile,
  }: {
    onSelectFile: (file: DataRoomTreeNode) => void;
  }) => (
    <>
      <button
        onClick={() =>
          onSelectFile({
            id: "local:test.pdf",
            kind: "pdf",
            name: "test.pdf",
            relativePath: "test.pdf",
          })
        }
        type="button"
      >
        Open test document
      </button>
      <button
        type="button"
        onClick={() =>
          onSelectFile({
            id: "local:second.pdf",
            kind: "pdf",
            name: "second.pdf",
            relativePath: "second.pdf",
          })
        }
      >
        Open second document
      </button>
    </>
  ),
}));

vi.mock("@/components/data-room/DocumentPreviewPanel", () => ({
  get DocumentPreviewPanel() {
    previewModule.loaded = true;
    return ({ onClose }: { onClose: () => void }) => (
      <section aria-label="Selected document preview">
        <button onClick={onClose} type="button">
          Close preview
        </button>
      </section>
    );
  },
}));

afterEach(cleanup);

function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error("Promise not initialized");
  };
  let reject: (error: Error) => void = () => {
    throw new Error("Promise not initialized");
  };
  const promise = new Promise<T>((complete, fail) => {
    resolve = complete;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("DataRoomPage", () => {
  beforeEach(() => {
    listDealDataRoom.mockReset();
    listDealDocuments.mockReset();
    previewDealDocument.mockReset();
    previewModule.loaded = false;
    listDealDocuments.mockResolvedValue([]);
    listDealDataRoom.mockResolvedValue({
      dealId: "project-alpha",
      rootName: "Data Room",
      rootPath: "/synthetic/data-room",
      tree: [
        {
          id: "local:test.pdf",
          kind: "pdf",
          name: "test.pdf",
          relativePath: "test.pdf",
        },
      ],
    });
    previewDealDocument.mockResolvedValue({
      fileName: "test.pdf",
      mimeType: "application/pdf",
      pdfBase64: "JVBERi0xLjQ=",
      sourceKind: "native",
    });
  });

  it.each(["empty", "files", "error"] as const)(
    "waits for file sources before showing the %s state",
    async (outcome) => {
      const local = deferred<DealDataRoom>();
      const stored = deferred<DealDocumentSummary[]>();
      listDealDataRoom.mockReturnValueOnce(local.promise);
      listDealDocuments.mockReturnValueOnce(stored.promise);
      render(
        <MemoryRouter>
          <DataRoomPage />
        </MemoryRouter>,
      );

      expect(
        screen.getByRole("status", { name: "Loading data room files" }),
      ).not.toBeNull();
      expect(
        screen.getByRole("heading", { name: "Data Room Vault" }),
      ).not.toBeNull();
      expect(
        screen.queryByRole("button", { name: "Open test document" }),
      ).toBeNull();
      expect(
        screen.queryByRole("heading", { name: "Upload your first file" }),
      ).toBeNull();

      await act(async () => local.resolve({
        dealId: "project-alpha",
        rootName: "Data Room",
        rootPath: "",
        tree: [],
      }));
      expect(
        screen.getByRole("status", { name: "Loading data room files" }),
      ).not.toBeNull();
      expect(
        screen.queryByRole("button", { name: "Open test document" }),
      ).toBeNull();

      await act(async () => {
        if (outcome === "error") stored.reject(new Error("Files unavailable"));
        else stored.resolve(
          outcome === "files"
            ? [{ fileId: "stored-1", displayName: "test.pdf", classification: null }]
            : [],
        );
      });

      expect(
        screen.queryByRole("status", { name: "Loading data room files" }),
      ).toBeNull();
      if (outcome === "files") {
        expect(
          screen.getByRole("button", { name: "Open test document" }),
        ).not.toBeNull();
      } else {
        expect(screen.getByRole("heading", {
          name: outcome === "empty"
            ? "Upload your first file"
            : "Data room unavailable",
        })).not.toBeNull();
        expect(
          screen.queryByRole("button", { name: "Open test document" }),
        ).toBeNull();
      }
    },
  );

  it("keeps the category explorer on landing and after closing previews, and opens its upload dialog", async () => {
    const user = userEvent.setup({ skipHover: true });
    render(
      <MemoryRouter initialEntries={["/hub/deals/project-alpha/data-room"]}>
        <Routes>
          <Route
            element={<DataRoomPage />}
            path="/hub/deals/:dealId/data-room"
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(document.querySelectorAll(".workspace-main-surface")).toHaveLength(
      1,
    );
    expect(screen.getByRole("navigation", { name: "Data room files" })).not.toBeNull();
    expect(
      document.querySelector("[data-workspace-sidebar-replacement]"),
    ).not.toBeNull();
    expect(previewModule.loaded).toBe(false);
    await user.click(await screen.findByRole("button", { name: "Uncategorized" }));
    await user.click(screen.getByRole("button", { name: "test.pdf" }));

    expect(
      await screen.findByRole("region", { name: "Selected document preview" }),
    ).not.toBeNull();
    expect(previewModule.loaded).toBe(true);
    expect(screen.getByRole("navigation", { name: "Data room files" })).not.toBeNull();
    expect(
      document.querySelector("[data-workspace-sidebar-replacement]"),
    ).not.toBeNull();
    await screen.findByRole("button", { name: "Close preview" });
    const openViewer = screen.getByRole("region", { name: "Selected document preview" });
    await user.click(screen.getByRole("tab", { name: "Deal Room" }));
    expect(screen.getByRole("region", { name: "Selected document preview" })).toBe(openViewer);
    expect(screen.getByRole("link", { name: "Data Room" }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("link", { name: "Analysis" }).getAttribute("href")).toBe("/hub/deals/project-alpha/analysis");
    await user.click(screen.getByRole("tab", { name: "Data Room" }));
    expect(screen.getByRole("region", { name: "Selected document preview" })).toBe(openViewer);
    expect(
      screen.getByRole("navigation", { name: "Data room files" }),
    ).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "All files" }));
    expect(screen.queryByRole("region", { name: "Selected document preview" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open test document" })).not.toBeNull();
    expect(screen.getByRole("tab", { name: "test.pdf" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Uncategorized" }).getAttribute("aria-expanded")).toBe("true");
    await user.click(screen.getByRole("button", { name: "test.pdf" }));
    expect(previewDealDocument).toHaveBeenCalledTimes(1);

    await screen.findByRole("button", { name: "Close preview" });
    const viewer = screen.getByRole("region", {
      name: "Selected document preview",
    });
    await user.click(screen.getByRole("button", { name: "Upload files" }));
    expect(
      (await screen.findByRole("dialog", { name: "Upload files" })).dataset
        .slot,
    ).toBe("dialog-content");
    expect(screen.getByRole("button", { name: "Browse files to upload" })).toBe(
      document.activeElement,
    );

    const refresh = deferred<DealDocumentSummary[]>();
    listDealDocuments.mockReturnValueOnce(refresh.promise);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(listDealDocuments).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("region", { name: "Selected document preview" }),
    ).toBe(viewer);
    expect(
      screen.queryByRole("status", { name: "Loading data room files" }),
    ).toBeNull();
    await act(async () => refresh.resolve([]));

    await user.click(screen.getByRole("button", { name: "Close preview" }));
    expect(screen.getByRole("navigation", { name: "Data room files" })).not.toBeNull();
    expect(
      document.querySelector("[data-workspace-sidebar-replacement]"),
    ).not.toBeNull();
  });
  it("opens, switches, and closes browser tabs with only one active viewer", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <DataRoomPage />
      </MemoryRouter>,
    );
    await user.click(
      await screen.findByRole("button", { name: "Open test document" }),
    );
    await screen.findByRole("region", { name: "Selected document preview" });
    expect(
      screen
        .getByRole("tab", { name: "test.pdf" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    await user.click(screen.getByRole("button", { name: "Add document tab" }));
    expect(
      screen.queryByRole("region", { name: "Selected document preview" }),
    ).toBeNull();
    expect(screen.getByRole("tab", { name: "New tab" })).not.toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Open second document" }),
    );
    expect(
      screen.getAllByRole("region", { name: "Selected document preview" }),
    ).toHaveLength(1);
    await user.click(screen.getByRole("tab", { name: "test.pdf" }));
    expect(previewDealDocument).toHaveBeenCalledTimes(2);
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "second.pdf" })).toBe(
      document.activeElement,
    );
    expect(
      screen
        .getByRole("tab", { name: "second.pdf" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    await user.keyboard("{Delete}");
    expect(screen.queryByRole("tab", { name: "second.pdf" })).toBeNull();
    expect(screen.getByRole("tab", { name: "test.pdf" })).toBe(
      document.activeElement,
    );
    await user.click(screen.getByRole("button", { name: "Close test.pdf" }));
    expect(screen.queryByRole("tablist", { name: "Open documents" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Open test document" }),
    ).not.toBeNull();
    expect(screen.getByRole("navigation", { name: "Data room files" })).not.toBeNull();
  });
});
