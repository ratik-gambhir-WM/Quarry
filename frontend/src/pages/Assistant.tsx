import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useWorkspace } from "../app/WorkspaceProvider";
import { QueryChatThread } from "../components/chat/QueryChat";
import { QueryChatRuntimeProvider } from "../components/chat/QueryChatRuntimeProvider";
import { WorkspaceHeader } from "../components/hub/WorkspaceHeader";
import { WorkspaceHomeShell } from "../components/hub/WorkspaceHomeShell";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";

export function Assistant() {
  const [scope, setScope] = useState<"all" | "freeform">("all");
  const [contextTruncated, setContextTruncated] = useState(false);
  const { email = "" } = useWorkspace();
  const { state }: { state: unknown } = useLocation();
  const initialDraft =
    state && typeof state === "object" && "assistantDraft" in state &&
    typeof state.assistantDraft === "string" ? state.assistantDraft : "";

  return (
    <QueryChatRuntimeProvider
      key={`${email}:${scope}`}
      scope={scope}
      onContextTruncated={setContextTruncated}
      userEmail={email}
      initialDraft={initialDraft}
    >
      <WorkspaceHomeShell
        activeHomeSection="assistant"
        contentMode="fill"
        header={
          <WorkspaceHeader
            title="Assistant"
            actions={
              <Select
                value={scope}
                onValueChange={(value) => setScope(value === "freeform" ? "freeform" : "all")}
              >
                <SelectTrigger aria-label="Chat scope" className="h-8 gap-2 border-transparent px-3 text-[12px] text-muted [@media(hover:hover)]:hover:bg-surface-container-high">
                  <SelectValue>{scope === "all" ? "All chats" : "Freeform chats"}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end" position="popper">
                  <SelectItem value="all">All chats</SelectItem>
                  <SelectItem value="freeform">Freeform chats</SelectItem>
                </SelectContent>
              </Select>
            }
          />
        }
        sidebarMode="assistant"
      >
        <QueryChatThread contextTruncated={contextTruncated} />
      </WorkspaceHomeShell>
    </QueryChatRuntimeProvider>
  );
}
