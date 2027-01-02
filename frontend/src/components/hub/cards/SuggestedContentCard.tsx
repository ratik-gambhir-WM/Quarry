import { FileSpreadsheet, FileText, FolderOpen } from "lucide-react";
import {
  suggestedContentByTab,
  type SuggestedContentTab,
} from "../../../fixtures/hub/suggestedContent";
import { Badge } from "../../ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui/tabs";

const tabs: SuggestedContentTab[] = ["Bookmarks", "Drafts", "Global Variables"];
const tabLabels: Record<SuggestedContentTab, string> = {
  Bookmarks: "Recently opened files",
  Drafts: "Files to review",
  "Global Variables": "Working papers",
};

const fileIcons = {
  doc: FileText,
  folderOpen: FolderOpen,
  pdf: FileText,
  sheet: FileSpreadsheet,
};

export function SuggestedContentCard() {
  return (
    <section aria-labelledby="saved-work-title" className="flex min-w-0 flex-col gap-5 border-t border-outline-variant/60 pt-8">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="saved-work-title" className="text-[15px] font-medium leading-6 tracking-tight text-on-surface">Saved work</h2>
          <Badge variant="secondary" className="rounded-md px-2 py-1 text-[11px] font-normal text-muted">Sample content</Badge>
        </div>
        <p className="max-w-prose text-pretty text-[13px] leading-5 text-muted">Preview sample files and working papers. These examples aren’t connected to your files.</p>
      </div>
      <Tabs defaultValue="Bookmarks" className="min-w-0 gap-5">
        <TabsList aria-label="Content views" className="h-auto w-fit max-w-full flex-wrap justify-start gap-1 rounded-lg bg-surface-container-high p-1">
          {tabs.map((tab) => (
            <TabsTrigger key={tab} value={tab} className="min-h-10 flex-auto rounded-md px-3 py-2 text-[13px] font-medium duration-[var(--motion-content)] active:bg-surface-container-lowest/60 data-[state=active]:bg-surface-container-lowest data-[state=active]:shadow-sm [@media(hover:hover)]:hover:text-on-surface focus-visible:transition-none sm:flex-none">
              {tabLabels[tab]}
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((tab) => (
          <TabsContent key={tab} value={tab} className="space-y-6">
            {suggestedContentByTab[tab].map((group) => (
              <div key={group.label} className="space-y-2">
                <h3 className="text-[12px] font-medium leading-5 text-muted">{group.label}</h3>
                <ul className="divide-y divide-outline-variant/50">
                  {group.items.map((item) => {
                    const FileIcon = fileIcons[item.icon];
                    return (
                      <li key={item.label} className="flex min-h-14 items-center gap-3 py-3 text-[13px] leading-5 text-on-surface">
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-outline-variant/60 bg-surface-container-low text-muted">
                          <FileIcon aria-hidden="true" className="size-4" />
                        </span>
                        <span className="min-w-0 break-words">{item.label}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
