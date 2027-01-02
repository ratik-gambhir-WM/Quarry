import { useState } from "react";
import krispLogo from "../assets/integrations/krisp.png";
import { GranolaConnectionCard } from "../components/granola/GranolaConnectionCard";
import { useSearchParams } from "react-router-dom";
import { useUser } from "../auth/UserProvider";
import { WorkspaceHomeShell } from "../components/hub/WorkspaceHomeShell";
import { WorkspaceCard } from "../components/hub/WorkspaceCard";
import { WorkspaceHeader } from "../components/hub/WorkspaceHeader";
import { Button } from "../components/ui/stealth/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Textarea } from "../components/ui/textarea";

const tabClassName = "min-h-11 border-b-2 border-transparent px-0 text-sm font-medium data-[state=active]:border-primary data-[state=active]:text-primary";

export function AccountPage() {
  const { user, logout } = useUser();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const tab = requestedTab === "integrations" || requestedTab === "writing" ? requestedTab : "profile";
  const [pending, setPending] = useState(false);
  const [tone, setTone] = useState("Professional");
  const [length, setLength] = useState("Balanced");
  const [instructions, setInstructions] = useState("");
  if (!user) return null;

  return (
    <WorkspaceHomeShell
      activeHomeSection="account"
      header={<WorkspaceHeader title="Settings" />}
    >
      <div className="mx-auto w-full max-w-5xl pb-10">
        <div className="mb-7">
          <h2 className="type-h1 text-text-main">Make Quarry yours</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Your profile, connected tools, and the way AI writes with you.
          </p>
        </div>

        <Tabs value={tab} onValueChange={(value) => setSearchParams((previous) => {
          const next = new URLSearchParams(previous);
          if (value === "profile") next.delete("tab");
          else next.set("tab", value);
          return next;
        })}>
          <TabsList aria-label="Settings sections" className="mb-8 justify-start gap-6 overflow-x-auto border-b border-outline-variant">
            <TabsTrigger className={tabClassName} value="profile">Profile</TabsTrigger>
            <TabsTrigger className={tabClassName} value="integrations">Integrations</TabsTrigger>
            <TabsTrigger className={tabClassName} value="writing">AI writing style</TabsTrigger>
          </TabsList>

          <TabsContent value="profile" className="space-y-8">
            <section aria-labelledby="profile-heading" className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-12">
              <div>
                <h3 id="profile-heading" className="type-h3 text-text-main">Your profile</h3>
                <p className="mt-2 text-sm leading-6 text-muted">Your account details and workspace identity.</p>
              </div>
              <div className="min-w-0">
                <div className="mb-6 flex items-center gap-4">
                  <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/8 text-lg font-medium text-primary">
                    {user.firstName.charAt(0)}{user.lastName.charAt(0)}
                  </span>
                  <div className="min-w-0">
                    <p className="break-words text-base font-medium text-text-main">Workspace identity</p>
                    <p className="mt-1 text-xs text-muted">Quarry account</p>
                  </div>
                </div>
                <dl className="divide-y divide-outline-variant border-y border-outline-variant">
                  {[
                    ["Name", `${user.firstName} ${user.lastName}`],
                    ["Username", user.username],
                    ["Email", user.email],
                    ["Job title", user.jobTitle ?? "Not provided"],
                  ].map(([label, value]) => (
                    <div className="grid gap-2 py-4 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-5" key={label}>
                      <dt className="text-sm text-muted">{label}</dt>
                      <dd className="min-w-0 break-words text-sm text-text-main">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>
            <section aria-labelledby="session-heading" className="grid gap-5 border-t border-outline-variant pt-7 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-12">
              <div>
                <h3 id="session-heading" className="text-sm font-medium text-text-main">Account session</h3>
                <p className="mt-2 text-sm leading-6 text-muted">Sign out of Quarry on this device.</p>
              </div>
              <div>
                <Button
                  type="button"
                  loading={pending}
                  loadingText="Signing out…"
                  onClick={() => {
                    if (pending) return;
                    setPending(true);
                    void logout();
                  }}
                >
                  Sign out
                </Button>
              </div>
            </section>
          </TabsContent>

          <TabsContent value="integrations">
            <div className="mb-6">
              <h3 className="type-h3 text-text-main">Bring your tools together</h3>
              <p className="mt-2 text-sm leading-6 text-muted" id="integration-preview-note">
                Connect Granola to import meeting summaries and transcripts. Krisp is coming soon.
              </p>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <IntegrationCard name="Krisp" description="Bring meeting notes from Krisp into your deal workflow. Coming soon." logo={krispLogo} />
              <GranolaConnectionCard />
            </div>
          </TabsContent>

          <TabsContent value="writing">
            <section aria-labelledby="writing-heading" className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-12">
              <div>
                <h3 id="writing-heading" className="type-h3 text-text-main">AI writing style</h3>
                <p className="mt-2 text-sm leading-6 text-muted">Set the tone for summaries, drafts, and everyday answers.</p>
                <p className="mt-4 text-xs leading-5 text-muted" id="writing-preview-note">Preview only. Changes stay on this page and are not saved or applied to AI responses.</p>
              </div>
              <div className="min-w-0 space-y-6" aria-describedby="writing-preview-note">
                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label htmlFor="writing-tone" className="block text-sm font-medium text-text-main">Tone</label>
                    <Select value={tone} onValueChange={setTone}>
                      <SelectTrigger id="writing-tone" className="w-full bg-surface-container-lowest"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Professional">Professional</SelectItem>
                        <SelectItem value="Conversational">Conversational</SelectItem>
                        <SelectItem value="Direct">Direct</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <label htmlFor="writing-length" className="block text-sm font-medium text-text-main">Response length</label>
                    <Select value={length} onValueChange={setLength}>
                      <SelectTrigger id="writing-length" className="w-full bg-surface-container-lowest"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Concise">Concise</SelectItem>
                        <SelectItem value="Balanced">Balanced</SelectItem>
                        <SelectItem value="Detailed">Detailed</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <label htmlFor="writing-instructions" className="text-sm font-medium text-text-main">Custom instructions</label>
                  <p className="mb-3 mt-1 text-xs leading-5 text-muted" id="writing-instructions-help">Add preferences for structure, vocabulary, or things to avoid.</p>
                  <Textarea id="writing-instructions" aria-describedby="writing-instructions-help writing-preview-note" className="min-h-36 resize-y" value={instructions} onChange={(event) => setInstructions(event.target.value)} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-outline-variant pt-5">
                  <p className="text-xs text-muted">{tone} tone · {length.toLowerCase()} responses</p>
                  <Button type="button" onClick={() => {
                    setTone("Professional");
                    setLength("Balanced");
                    setInstructions("");
                  }}>Reset preferences</Button>
                </div>
              </div>
            </section>
          </TabsContent>
        </Tabs>
      </div>
    </WorkspaceHomeShell>
  );
}

function IntegrationCard({ name, description, logo }: { name: string; description: string; logo: string }) {
  return (
    <WorkspaceCard radius="compact" className="flex flex-col p-5 sm:p-6" aria-label={name}>
      <div className="flex items-center justify-between gap-4">
        <img src={logo} alt="" width={44} height={44} className="size-11 shrink-0 rounded-lg object-contain" />
        <span className="text-xs text-muted">Not connected</span>
      </div>
      <h4 className="mt-5 text-base font-medium text-text-main">{name}</h4>
      <p className="mb-6 mt-2 flex-1 text-sm leading-6 text-muted">{description}</p>
      <Button type="button" className="self-start" disabled aria-describedby="integration-preview-note">Connect {name}</Button>
    </WorkspaceCard>
  );
}
