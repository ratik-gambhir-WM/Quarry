import { useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ChartNoAxesColumnIncreasing, ClipboardList, FolderKanban, House } from "lucide-react";
import { WorkspaceMain } from "../../components/hub/WorkspaceLayout";
import { WorkspaceHeader } from "../../components/hub/WorkspaceHeader";
import { SidebarFrame } from "../../components/hub/sidebar/SidebarFrame";
import { DealRoomSidebarNavigation } from "../../components/hub/sidebar/DealRoomWorkspaceSidebar";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Tabs, TabsContent, TabsIndicator, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select";
import type { WorkspaceLocationState } from "../../data/workspace";
import { useContentTransition } from "../../hooks/useContentTransition";
import { useDealRoom } from "../DealRoomPage";

const sections = [
  { value: "projects", label: "Recommended projects", icon: FolderKanban, description: "Turn assessment priorities into a focused project plan." },
  { value: "maturity", label: "Maturity ratings", icon: ChartNoAxesColumnIncreasing, description: "Review capabilities and maturity across the deal’s scope." },
  { value: "findings", label: "Findings", icon: ClipboardList, description: "Bring observations, evidence, and recommended actions together." },
] as const;

export function DealAnalysisPage() {
  const { deal, email, navigationState } = useDealRoom();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const section = sections.find((item) => item.value === searchParams.get("view")) ?? sections[0];
  const contentRef = useContentTransition(section.value);
  const SectionIcon = section.icon;

  function selectSection(value: string) {
    if (value === section.value) return;
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value === "projects") next.delete("view");
      else next.set("view", value);
      return next;
    }, { state: location.state });
  }

  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-1">
      <div className="contents" data-workspace-sidebar-replacement>
        <AnalysisSidebar
          key={deal.room.id}
          dealId={deal.room.id}
          dealName={deal.room.name}
          email={email}
          navigationState={navigationState}
          section={section.value}
          onSectionChange={selectSection}
        />
      </div>
      <WorkspaceMain header={
        <WorkspaceHeader
          title="Analysis"
          afterTitle={<span className="hidden truncate text-[12px] text-muted sm:inline">· {deal.room.name}</span>}
          actions={
            <div className="lg:hidden">
              <Select value={section.value} onValueChange={selectSection}>
                <SelectTrigger aria-label="Analysis section" className="max-w-48 text-xs"><SelectValue>{section.label}</SelectValue></SelectTrigger>
                <SelectContent position="popper" align="end">
                  {sections.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          }
        />
      }>
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6" ref={contentRef}>
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[24px] font-normal leading-8 tracking-tight text-on-surface">{section.label}</h2>
              <p className="mt-2 text-[13px] leading-6 text-muted">{section.description}</p>
            </div>
            <Badge variant="outline" className="rounded-md text-[11px] font-normal text-muted">Layout preview</Badge>
          </header>
          <div className="flex min-h-72 flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-outline-variant bg-surface-container-low/50 px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-xl border border-outline-variant/60 bg-surface-container-lowest text-muted">
              <SectionIcon aria-hidden="true" className="size-5" />
            </span>
            <h3 className="text-[17px] font-medium text-on-surface">Your analysis workspace</h3>
            <p className="w-full max-w-[420px] text-[13px] leading-6 text-muted">
              This is a placeholder for {section.label.toLocaleLowerCase()}. Analysis data is not connected yet.
            </p>
          </div>
        </div>
      </WorkspaceMain>
    </div>
  );
}

function AnalysisSidebar({ dealId, dealName, email, navigationState, section, onSectionChange }: {
  dealId: string;
  dealName: string;
  email?: string;
  navigationState?: WorkspaceLocationState;
  section: string;
  onSectionChange(value: string): void;
}) {
  const [sidebarView, setSidebarView] = useState("analysis");
  return (
    <Tabs className="contents" value={sidebarView} onValueChange={setSidebarView}>
      <SidebarFrame
        alignedHeader
        email={email}
        navigationState={navigationState}
        profileSubtitle={dealName}
        headerStart={
          <Button asChild className="size-[1.6rem] text-sidebar-muted" size="icon" variant="ghost">
            <Link aria-label="Go to home page" state={navigationState} to="/hub" title="Home"><House aria-hidden="true" className="size-3.5" /></Link>
          </Button>
        }
        headerContent={
          <TabsList aria-label="Analysis sidebar views" className="relative mx-auto grid h-7 w-48 max-w-full grid-cols-2 rounded-lg border border-outline-variant bg-sidebar-selected p-0.5">
            <TabsIndicator className="inset-y-0.5 left-0.5 w-[calc((100%-0.25rem)/2)] rounded-md" style={{ transform: sidebarView === "analysis" ? "translateX(100%)" : "translateX(0)" }} />
            <TabsTrigger className="relative z-10 h-full rounded-md text-xs leading-4 text-sidebar-muted data-[state=active]:text-on-primary-container" value="deal-room">Deal Room</TabsTrigger>
            <TabsTrigger className="relative z-10 h-full rounded-md text-xs leading-4 text-sidebar-muted data-[state=active]:text-on-primary-container" value="analysis">Analysis</TabsTrigger>
          </TabsList>
        }
      >
        <TabsContent value="deal-room" forceMount hidden={sidebarView !== "deal-room"}>
          <DealRoomSidebarNavigation activeDealId={dealId} activeSection="analysis" navigationState={navigationState} disableActiveLink />
        </TabsContent>
        <TabsContent value="analysis" forceMount hidden={sidebarView !== "analysis"}>
          <nav aria-label="Analysis sections" className="space-y-1 pt-2">
            {sections.map(({ value, label, icon: Icon }) => (
              <Button
                key={value}
                aria-current={section === value ? "page" : undefined}
                className="h-auto min-h-9 w-full justify-start gap-3 whitespace-normal px-3 py-2 text-left text-[13px] font-normal text-sidebar-text aria-[current=page]:bg-sidebar-selected aria-[current=page]:text-sidebar-active"
                variant="ghost"
                onClick={() => onSectionChange(value)}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0 text-icon-knowledge" />
                {label}
              </Button>
            ))}
          </nav>
        </TabsContent>
      </SidebarFrame>
    </Tabs>
  );
}
