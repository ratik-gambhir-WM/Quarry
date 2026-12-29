import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { House } from "lucide-react";
import { flattenDataRoomFiles, type DataRoomTreeNode } from "../../data/dataRoom";
import { getDocumentCategoryLabel } from "../../data/documentCategories";
import type { DealExtractionLocationState } from "../../data/dealExtraction";
import { DealRoomSidebarNavigation } from "../hub/sidebar/DealRoomWorkspaceSidebar";
import { Tabs, TabsList, TabsTrigger, TabsContent, TabsIndicator } from "../ui/tabs";
import { SidebarFrame } from "../hub/sidebar/SidebarFrame";
import { Icon } from "../ui/Icon";
import { Button } from "../ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "../ui/accordion";

type DataRoomExplorerProps = {
  dealId: string;
  dealName: string;
  email?: string;
  navigationState?: DealExtractionLocationState;
  nodes: DataRoomTreeNode[];
  onSelectFile: (node: DataRoomTreeNode) => void;
  onUploadNewFile?: () => void;
  onShowFiles: () => void;
  filesSelected?: boolean;
  selectedFilePath?: string;
  treeLoading?: boolean;
};

export function DataRoomExplorer({
  dealId,
  dealName,
  email,
  navigationState,
  nodes,
  onSelectFile,
  onUploadNewFile,
  onShowFiles,
  filesSelected = false,
  selectedFilePath,
  treeLoading = false,
}: DataRoomExplorerProps) {
  const [sidebarView, setSidebarView] = useState("data-room");
  const categories = useMemo(() => {
    const groups = new Map<string, DataRoomTreeNode[]>();
    for (const { node } of flattenDataRoomFiles(nodes)) {
      const label = getDocumentCategoryLabel(
        node.classification?.primaryCategoryId,
      );
      const category = label === "N/A" ? "Uncategorized" : label;
      const files = groups.get(category);
      if (files) files.push(node);
      else groups.set(category, [node]);
    }
    return [...groups];
  }, [nodes]);

  return (
    <Tabs className="contents" value={sidebarView} onValueChange={setSidebarView}>
      <SidebarFrame
        alignedHeader
        email={email}
        navigationState={navigationState}
        profileSubtitle={dealName}
        headerStart={
          <Button
            asChild
            className="size-[1.6rem] text-sidebar-muted"
            size="icon"
            variant="ghost"
          >
            <Link aria-label="Go to home page" state={navigationState} to="/hub" title="Home">
              <House aria-hidden="true" className="size-3.5" />
            </Link>
          </Button>
        }
        headerContent={
          <TabsList
            aria-label="Sidebar views"
            className="relative mx-auto grid h-7 w-48 max-w-full grid-cols-2 rounded-lg border border-outline-variant bg-sidebar-selected p-0.5"
          >
            <TabsIndicator
              className="inset-y-0.5 left-0.5 w-[calc((100%-0.25rem)/2)] rounded-md"
              style={{
                transform: sidebarView === "data-room" ? "translateX(100%)" : "translateX(0)",
              }}
            />
            <TabsTrigger className="relative z-10 h-full rounded-md text-xs leading-4 text-sidebar-muted data-[state=active]:text-on-primary-container data-[state=active]:hover:bg-transparent!" value="deal-room">
              Deal Room
            </TabsTrigger>
            <TabsTrigger className="relative z-10 h-full rounded-md text-xs leading-4 text-sidebar-muted data-[state=active]:text-on-primary-container data-[state=active]:hover:bg-transparent!" value="data-room">
              Data Room
            </TabsTrigger>
          </TabsList>
        }
      >
        {() => (
          <>
            <TabsContent value="deal-room" forceMount hidden={sidebarView !== "deal-room"}>
              <DealRoomSidebarNavigation
                activeDealId={dealId}
                activeSection="data-room"
                navigationState={navigationState}
                disableActiveLink
              />
            </TabsContent>
            <TabsContent value="data-room" forceMount hidden={sidebarView !== "data-room"}>
              <nav aria-label="Data room files" className="space-y-2 pt-2">
                <div className="flex items-center gap-1">
                  <Button
                    aria-current={filesSelected ? "page" : undefined}
                    className="min-w-0 flex-1 justify-start text-sidebar-text aria-current:bg-sidebar-selected"
                    onClick={onShowFiles}
                    variant="ghost"
                  >
                    <Icon aria-hidden="true" name="listAlt" />
                    All files
                  </Button>
                  {onUploadNewFile ? (
                    <Button
                      aria-label="Upload files"
                      onClick={onUploadNewFile}
                      size="icon"
                      variant="ghost"
                    >
                      <Icon aria-hidden="true" name="plus" />
                    </Button>
                  ) : null}
                </div>
                {treeLoading ? (
                  <p className="px-2 text-xs text-sidebar-muted" role="status">
                    Loading files…
                  </p>
                ) : null}
                {!treeLoading && categories.length === 0 ? (
                  <p className="px-2 text-xs text-sidebar-muted">No files to browse.</p>
                ) : null}
                <Accordion type="multiple" className="gap-1">
                  {categories.map(([category, files]) => (
                    <AccordionItem className="border-0!" key={category} value={category}>
                      <AccordionTrigger className="items-center gap-2 px-2 py-2 text-[13px] text-sidebar-text hover:bg-sidebar-hover hover:no-underline">
                        <span className="flex min-w-0 items-start gap-2">
                          <Icon
                            aria-hidden="true"
                            className="mt-0.5 size-4 shrink-0 text-primary-container"
                            name="folderOpen"
                          />
                          <span className="min-w-0 break-words">{category}</span>
                        </span>
                      </AccordionTrigger>
                      <AccordionContent className="space-y-0.5 pb-1 pl-5">
                        {files.map((node) => {
                          const location = node.storedFileId
                            ? "Saved documents"
                            : `Local · ${node.relativePath ?? node.name}`;
                          return (
                            <Button
                              aria-description={location}
                              aria-current={
                                node.relativePath && node.relativePath === selectedFilePath
                                  ? "true"
                                  : undefined
                              }
                              className="h-auto min-h-8 w-full items-start justify-start gap-2 whitespace-normal py-1.5 text-left text-[13px] font-normal text-sidebar-text aria-current:bg-sidebar-selected aria-current:text-sidebar-active"
                              key={node.id}
                              onClick={() => onSelectFile(node)}
                              title={`${node.name} — ${location}`}
                              variant="ghost"
                            >
                              <Icon
                                aria-hidden="true"
                                className="mt-0.5 size-4 shrink-0 text-icon-knowledge"
                                name={node.kind === "pdf" ? "pdf" : node.kind === "sheet" ? "sheet" : "doc"}
                              />
                              <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                                {node.name}
                              </span>
                            </Button>
                          );
                        })}
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              </nav>
            </TabsContent>
          </>
        )}
      </SidebarFrame>
    </Tabs>
  );
}
