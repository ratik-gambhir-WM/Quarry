import { useState } from "react";
import { Search, X } from "lucide-react";
import { VaultTable } from "../components/hub/VaultTable";
import { WorkspaceHeader } from "../components/hub/WorkspaceHeader";
import { WorkspaceHomeShell } from "../components/hub/WorkspaceHomeShell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Badge } from "../components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { useContentTransition } from "../hooks/useContentTransition";
import { vaultTableRows } from "../fixtures/vault/items";

const vaultSections = [
  { label: "All items", type: null },
  { label: "Documents", type: "Document" },
  { label: "Insights", type: "Insight" },
  { label: "Links", type: "Link" },
  { label: "Prompts", type: "Prompt" },
  { label: "Notes", type: "Note" },
  { label: "Tasks", type: "Task" },
  { label: "Templates", type: "Template" },
  { label: "Global variables", type: "Variable" },
] as const;

const projects = [...new Set(vaultTableRows.map((row) => row.project))].sort();

export function VaultPage() {
  const [section, setSection] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [project, setProject] = useState("");
  const tableRef = useContentTransition(`${section ?? "all"}:${project}`);
  const search = query.trim().toLocaleLowerCase();
  const rows = vaultTableRows.filter((row) =>
    (section === null || row.type === section) &&
    (!project || row.project === project) &&
    (!search || [row.name, row.description, row.project, row.practiceArea, row.creator, row.type]
      .some((value) => value?.toLocaleLowerCase().includes(search))),
  );
  const hasFilters = section !== null || query !== "" || project !== "";

  function clearFilters() {
    setSection(null);
    setQuery("");
    setProject("");
  }

  return (
    <WorkspaceHomeShell
      activeHomeSection="vault"
      contentClassName="py-6"
      header={<WorkspaceHeader title="Vault" />}
    >
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 pb-8 sm:px-8">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[24px] font-normal leading-8 tracking-tight text-on-surface">Workspace library</h2>
            <p className="mt-1.5 text-[13px] leading-6 text-muted">
              Documents, insights, and tasks. Together in one place.
            </p>
          </div>
          <Badge variant="outline" className="mt-1 rounded-md border-outline-variant px-2 py-1 text-[11px] font-normal text-muted">
            Sample data
          </Badge>
        </header>

        <div role="group" aria-label="Vault categories" className="min-w-0 overflow-x-auto border-b border-outline-variant/70">
          <div className="flex min-w-max items-center gap-5">
            {vaultSections.map(({ label, type }) => {
              const count = vaultTableRows.filter((row) => type === null || row.type === type).length;
              const selected = section === type;
              return (
                <Button
                  key={label}
                  variant="ghost"
                  aria-pressed={selected}
                  onClick={() => setSection(type)}
                  className={"h-10 gap-2 rounded-none border-x-0 border-y-2 border-t-transparent px-0 text-[12px] shadow-none transition-colors motion-reduce:transition-none " +
                    (selected ? "border-b-primary text-primary" : "border-b-transparent text-muted")}
                >
                  {label}
                  <span className={"rounded px-1.5 text-[10px] tabular-nums " + (selected ? "bg-primary text-primary-foreground" : "bg-surface-container text-muted")}>{count}</span>
                </Button>
              );
            })}
          </div>
        </div>

        <section aria-label="Vault items" className="min-w-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-outline-variant/70 pb-4">
            <div className="relative w-full sm:max-w-[400px] sm:flex-1">
              <label htmlFor="vault-search" className="sr-only">Search Vault</label>
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input id="vault-search" type="search" placeholder="Search names, sources, or people" value={query} onChange={(event) => setQuery(event.target.value)} className="h-9 rounded-lg pl-9 shadow-none" />
            </div>
            <Select value={project || "all"} onValueChange={(value) => setProject(value === "all" ? "" : value)}>
              <SelectTrigger aria-label="Project" className="data-[size=default]:h-9 w-full justify-between rounded-lg bg-surface-container-lowest px-3 text-[12px] sm:w-44">
                <SelectValue>{project || "All projects"}</SelectValue>
              </SelectTrigger>
              <SelectContent align="start" position="popper">
                <SelectItem value="all">All projects</SelectItem>
                {projects.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
              </SelectContent>
            </Select>
            {hasFilters && <Button variant="ghost" onClick={clearFilters} className="h-9 gap-1.5 text-[12px] text-muted motion-reduce:transition-none"><X aria-hidden="true" className="size-3.5" />Clear filters</Button>}
            <p role="status" className="ml-auto text-[12px] tabular-nums text-muted">{rows.length} {rows.length === 1 ? "item" : "items"}</p>
          </div>
          <div ref={tableRef}>
            <VaultTable rows={rows} />
          </div>
        </section>
        <p className="text-[11px] leading-5 text-muted">Sample items are for preview. They aren’t connected to your workspace files.</p>
      </div>
    </WorkspaceHomeShell>
  );
}
