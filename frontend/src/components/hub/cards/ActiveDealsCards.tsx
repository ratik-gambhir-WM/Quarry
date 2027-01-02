import { ArrowRight, ArrowUpRight, BriefcaseBusiness, Inbox } from "lucide-react";
import { Link } from "react-router-dom";
import { useWorkspace } from "../../../app/WorkspaceProvider";
import { codeLabel, isTerminalDealStatus, partyNames } from "../../../data/dealModel";
import { getDealRoomPath } from "../../../data/workspace";
import { formatShortUtcDate } from "../../../lib/formatters";
import { EmptyState } from "../../empty-state";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Skeleton } from "../../ui/skeleton";
import { WorkspaceCard } from "../WorkspaceCard";

export function ActiveDealsCards() {
  const { deals, dealsResource, navigationState } = useWorkspace();
  const activeDeals = deals.filter((deal) => !isTerminalDealStatus(deal.portfolio.status));

  return (
    <section aria-labelledby="active-deals-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 id="active-deals-title" className="text-[15px] font-medium leading-6 tracking-tight text-on-surface">Active deals</h2>
          {dealsResource.status === "success" ? (
            <span className="inline-flex min-w-6 items-center justify-center rounded-md bg-surface-container-high px-1.5 py-0.5 text-[12px] leading-5 tabular-nums text-muted">{activeDeals.length}</span>
          ) : null}
        </div>
        <Button asChild variant="ghost" size="sm" className="group -mr-2.5 text-primary duration-[var(--motion-content)] ease-[var(--ease-out-expo)] focus-visible:transition-none motion-reduce:transition-none">
          <Link state={navigationState} to="/hub/deals">
            View all deals <ArrowRight aria-hidden="true" className="size-3.5 transition-transform duration-[var(--motion-content)] ease-[var(--ease-out-expo)] [@media(hover:hover)]:group-hover:translate-x-0.5 group-focus-visible:transition-none motion-reduce:transition-none" />
          </Link>
        </Button>
      </div>

      {dealsResource.status === "loading" ? (
        <div role="status" aria-label="Loading active deals">
          <span className="sr-only">Loading active deals…</span>
          <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((id) => <Skeleton className="h-60 rounded-2xl motion-reduce:animate-none" key={id} />)}
          </div>
        </div>
      ) : dealsResource.status === "error" ? (
        <WorkspaceCard className="px-6 py-8" radius="small">
          <p className="text-[13px] leading-6 text-muted">Active deals are unavailable. Use Retry above to load your workspace.</p>
        </WorkspaceCard>
      ) : activeDeals.length === 0 ? (
        <EmptyState
          className="w-full max-w-none py-12 [&_p]:max-w-[34ch]"
          icon={<Inbox aria-hidden="true" className="size-6" />}
          title="No active deals yet"
          description="Open Deals to create a deal or review your completed work."
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {activeDeals.map(({ room, portfolio }) => (
            <li className="min-w-0" key={room.id}>
              <WorkspaceCard interactive radius="small" className="h-full overflow-hidden focus-within:ring-2 focus-within:ring-ring focus-within:transition-none motion-reduce:transition-none">
                <Link
                  aria-label={`Open ${room.name}`}
                  className="group flex h-full min-h-60 flex-col p-5 outline-none active:bg-surface-container-high"
                  state={navigationState}
                  to={getDealRoomPath(room.id)}
                >
                  <div className="mb-5 flex items-start justify-between gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-outline-variant/60 bg-surface-container-low text-muted">
                      <BriefcaseBusiness aria-hidden="true" className="size-4" />
                    </span>
                    <ArrowUpRight aria-hidden="true" className="size-4 text-muted transition-transform duration-[var(--motion-content)] ease-[var(--ease-out-expo)] [@media(hover:hover)]:group-hover:translate-x-0.5 [@media(hover:hover)]:group-hover:-translate-y-0.5 group-focus-visible:transition-none motion-reduce:transition-none" />
                  </div>
                  <h3 className="break-words text-[18px] font-medium leading-6 tracking-tight text-on-surface">{room.name}</h3>
                  <p className="mt-1.5 break-words text-[13px] leading-5 text-muted">{partyNames(portfolio.parties, "target") ?? "Target company not set"}</p>
                  <div className="mt-4 mb-5">
                    <Badge variant="secondary" className="h-auto max-w-full whitespace-normal rounded-md py-1 text-[11px] leading-4">{codeLabel(portfolio.status)}</Badge>
                  </div>
                  <div className="mt-auto flex flex-wrap items-end justify-between gap-3 border-t border-outline-variant/60 pt-3 text-[12px] leading-5 text-muted">
                    <span>{codeLabel(portfolio.engagementType)}</span>
                    <span className="text-right"><span className="block text-[11px]">Expected close</span><span className="tabular-nums text-on-surface-variant">{formatShortUtcDate(portfolio.expectedCloseDate)}</span></span>
                  </div>
                </Link>
              </WorkspaceCard>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
