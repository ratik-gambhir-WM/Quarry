import { ActiveDealsCards } from "../components/hub/cards/ActiveDealsCards";
import { SuggestedContentCard } from "../components/hub/cards/SuggestedContentCard";
import { WorkspaceHeader } from "../components/hub/WorkspaceHeader";
import { WorkspaceHomeShell } from "../components/hub/WorkspaceHomeShell";

export function HubPage() {
  return (
    <WorkspaceHomeShell header={<WorkspaceHeader title="Home" />}>
      <div className="mx-auto flex w-full min-w-0 max-w-[960px] flex-col gap-8 pb-10">
        <div className="flex flex-col gap-2">
          <h2 className="type-h1 text-balance text-on-surface">Your workspace</h2>
          <p className="type-body-sm max-w-prose text-pretty text-on-surface-variant">
            Pick up where you left off. Your active deals, all in one place.
          </p>
        </div>

        <ActiveDealsCards />

        <SuggestedContentCard />
      </div>
    </WorkspaceHomeShell>
  );
}
