import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Button } from "../ui/button";
import { SidebarCollapseIcon } from "../ui/SidebarCollapseIcon";

const WorkspaceSidebarContext = createContext<{
  collapsed: boolean;
  toggle(): void;
} | null>(null);

export function WorkspaceSidebarProvider({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const toggle = useCallback(() => setCollapsed((previous) => !previous), []);
  const value = useMemo(() => ({ collapsed, toggle }), [collapsed, toggle]);
  return <WorkspaceSidebarContext.Provider value={value}>{children}</WorkspaceSidebarContext.Provider>;
}

// Standalone sidebar/main renderings have no shared toggle; WorkspaceShell supplies it in the app.
export function useWorkspaceSidebar() {
  return useContext(WorkspaceSidebarContext);
}

export function WorkspaceSidebarToggle() {
  const sidebar = useWorkspaceSidebar();
  if (!sidebar) return null;
  const label = sidebar.collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <Button
      aria-expanded={!sidebar.collapsed}
      aria-label={label}
      title={label}
      className="quarry-sidebar-motion hidden size-8 shrink-0 text-muted lg:inline-flex"
      onClick={sidebar.toggle}
      size="icon"
      variant="ghost"
    >
      <SidebarCollapseIcon className={`size-4 ${sidebar.collapsed ? "rotate-180" : ""}`} />
    </Button>
  );
}
