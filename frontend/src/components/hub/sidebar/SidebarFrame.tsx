import { useState } from "react";
import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import {
  getTeamLabel,
  WorkspaceDeal,
  WorkspaceLocationState,
} from "../../../data/workspace";
import { DataRoomToolsDial } from "../../data-room/DataRoomToolsProvider";
import { Icon } from "../../ui/Icon";
import { SidebarIcon } from "./SidebarIcon";
import { ProfilePreferences } from "./ProfilePreferences";
import { DropdownMenu, DropdownMenuTrigger } from "../../ui/dropdown-menu";

type SidebarFrameProps = {
  alignedHeader?: boolean;
  children: ReactNode | ((state: { collapsed: boolean }) => ReactNode);
  email?: string;
  headerContent?: ReactNode;
  headerStart?: ReactNode;
  headerIdentity?: ReactNode;
  headerBackLabel?: string;
  headerBackTo?: string;
  showHeaderBackButton?: boolean;
  navigationState?: WorkspaceLocationState;
  profileDeal?: WorkspaceDeal;
  profileSubtitle?: string;
  sidebarIcon?: "bookOpen" | "dashboard" | "folderOpen" | "home";
  sidebarLabel?: string;
};

export function SidebarFrame({
  alignedHeader = false,
  children,
  email,
  headerContent,
  headerStart,
  headerIdentity,
  headerBackLabel = "Back to home page",
  headerBackTo = "/hub",
  navigationState,
  profileDeal,
  profileSubtitle,
  sidebarIcon = "home",
  sidebarLabel = "Workspace",
  showHeaderBackButton = true,
}: SidebarFrameProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const teamLabel = getTeamLabel(email);
  const subtitle = profileDeal
    ? profileDeal.room.name
    : (profileSubtitle ?? "Your workspace");

  return (
    <aside
      className={`workspace-sidebar quarry-sidebar-motion hidden h-full shrink-0 overflow-hidden text-sidebar-text transition-[width] duration-[var(--motion-sidebar)] ease-[var(--ease-out-expo)] lg:flex [font-family:var(--font-sidebar)] ${
        collapsed ? "w-12" : "w-72"
      }`}
    >
      <div className="flex h-full min-h-0 w-full flex-col">
        <div
          className={
            alignedHeader
              ? `relative flex h-12 shrink-0 items-center gap-2 ${
                  collapsed ? "px-2" : "px-4"
                }`
              : `flex shrink-0 items-center gap-2 pt-4 ${collapsed ? "px-2" : "px-4"}`
          }
        >
          {!collapsed ? headerStart : null}
          {headerContent ? (
            collapsed ? null : (
              <div className="min-w-0 flex-1">{headerContent}</div>
            )
          ) : (
            <>
              {showHeaderBackButton && !collapsed ? (
                <NavLink
                  aria-label={headerBackLabel}
                  className="group flex h-8 w-8 items-center justify-center rounded-lg text-sidebar-muted transition hover:bg-sidebar-hover hover:text-sidebar-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-fixed"
                  end
                  state={navigationState}
                  title={headerBackLabel}
                  to={headerBackTo}
                >
                  <Icon
                    className="h-4 w-4 transition-transform group-hover:-translate-x-0.5"
                    name="arrowLeft"
                  />
                </NavLink>
              ) : null}

              {collapsed
                ? null
                : (headerIdentity ?? (
                    <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-sidebar-selected px-2 py-1.5 text-sidebar-active">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-container text-on-primary-container shadow-[0_4px_12px_rgba(7,1,84,0.12)]">
                        <SidebarIcon inheritColor className="h-4 w-4" name={sidebarIcon} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-5">
                        {sidebarLabel}
                      </span>
                    </div>
                  ))}
            </>
          )}

          <button
            aria-controls="workspace-sidebar-navigation"
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={`${collapsed ? "mx-auto" : "ml-auto"} flex h-[1.6rem] w-[1.6rem] shrink-0 items-center justify-center rounded-md text-sidebar-muted transition hover:bg-sidebar-hover hover:text-sidebar-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-fixed`}
            onClick={() => {
              setCollapsed((isCollapsed) => !isCollapsed);
              setProfileMenuOpen(false);
            }}
            type="button"
          >
            <Icon
              className={`h-3.5 w-3.5 transition-transform ${collapsed ? "rotate-180" : ""}`}
              name="sidebar"
            />
          </button>
        </div>

        {/* Match the main panel’s 8px bottom margin plus its 1px border. */}
        <div
          hidden={collapsed}
          className={`${collapsed ? "hidden" : "flex"} min-h-0 flex-1 flex-col px-4 pt-4 pb-[9px]`}
        >
          <div
            id="workspace-sidebar-navigation"
            className={`min-h-0 flex-1 overflow-y-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
              alignedHeader ? "pt-2" : "pt-6"
            }`}
          >
            {typeof children === "function"
              ? children({ collapsed })
              : children}
          </div>

          <div data-slot="workspace-sidebar-footer" className="flex h-12 shrink-0 items-center border-t border-outline-variant/70">
            <div className="relative w-full">
              <div className={`flex items-center gap-2 ${collapsed ? "flex-col" : ""}`}>
                <DropdownMenu open={profileMenuOpen} onOpenChange={setProfileMenuOpen}>
                  <DropdownMenuTrigger asChild>
                    <button
                      aria-label={`${teamLabel} profile`}
                      className={`flex h-9 min-w-0 flex-1 items-center rounded-lg text-left transition hover:bg-sidebar-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-fixed ${
                        collapsed ? "justify-center px-0" : "gap-2.5 px-2"
                      }`}
                      type="button"
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary-fixed-dim text-white">
                        <span className="text-[11px] font-semibold">
                          {teamLabel.slice(0, 1)}
                        </span>
                      </div>
                      {collapsed ? null : (
                        <div className="min-w-0">
                          <p className="truncate text-[12px] font-medium leading-4 text-sidebar-active">
                            {teamLabel}
                          </p>
                          <p className="truncate text-[10px] font-normal leading-3 text-sidebar-muted">
                            {subtitle}
                          </p>
                        </div>
                      )}
                    </button>
                  </DropdownMenuTrigger>
                  {profileMenuOpen ? <ProfilePreferences email={email} navigationState={navigationState} /> : null}
                </DropdownMenu>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center">
                  <DataRoomToolsDial />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
