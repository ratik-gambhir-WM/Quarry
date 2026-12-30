// @vitest-environment happy-dom

import type { ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { Assistant } from "@/pages/Assistant";

const { shellProps } = vi.hoisted(() => ({ shellProps: vi.fn() }));

vi.mock("@/app/WorkspaceProvider", () => ({
  useWorkspace: () => ({ email: "analyst@example.com" }),
}));
vi.mock("@/components/chat/QueryChat", () => ({
  QueryChatThread: () => <div>Assistant chat</div>,
}));
vi.mock("@/components/chat/QueryChatRuntimeProvider", () => ({
  QueryChatRuntimeProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/hub/WorkspaceHomeShell", () => ({
  WorkspaceHomeShell: ({
    children,
    ...props
  }: {
    activeHomeSection?: string;
    children: ReactNode;
    contentMode?: string;
    header?: ReactNode;
    sidebarMode?: string;
  }) => {
    shellProps(props);
    return (
      <>
        {props.header}
        {children}
      </>
    );
  },
}));

afterEach(cleanup);

describe("Assistant", () => {
  it("uses the Assistant chat sidebar, fill layout, and unchanged header title", () => {
    render(<MemoryRouter><Assistant /></MemoryRouter>);

    expect(screen.getByText("Assistant chat")).toBeTruthy();
    expect(screen.getByText("Assistant")).toBeTruthy();
    expect(shellProps).toHaveBeenCalledWith(
      expect.objectContaining({
        activeHomeSection: "assistant",
        contentMode: "fill",
        sidebarMode: "assistant",
      }),
    );
  });

  it("offers chat scope through the shared keyboard-accessible selector", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><Assistant /></MemoryRouter>);
    const selector = screen.getByRole("combobox", { name: "Chat scope" });
    expect(selector.textContent).toContain("All chats");
    selector.focus();
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("option", { name: "Freeform chats" }));
    expect(screen.getByRole("combobox", { name: "Chat scope" }).textContent).toContain("Freeform chats");
  });
});
