import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { LogOut, MessageSquare, Settings } from "lucide-react";
import { useUser } from "../../../auth/UserProvider";
import { getTeamLabel, type WorkspaceLocationState } from "../../../data/workspace";
import { Avatar, AvatarFallback } from "../../ui/avatar";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "../../ui/dropdown-menu";

type ProfilePreferencesProps = {
  email?: string;
  navigationState?: WorkspaceLocationState;
};

const itemClassName = "min-h-8 gap-2.5 rounded-lg px-3 text-[13px] pointer-coarse:min-h-11";

export function ProfilePreferences({ email, navigationState }: ProfilePreferencesProps) {
  const navigate = useNavigate();
  const { user, logout } = useUser();
  const [signingOut, setSigningOut] = useState(false);
  const name = user ? `${user.firstName} ${user.lastName}` : getTeamLabel(email);
  const initials = user
    ? `${user.firstName.charAt(0)}${user.lastName.charAt(0)}`
    : name.charAt(0);

  function openSettings() {
    const workspaceEmail = email?.trim();
    navigate("/hub/account", {
      state: workspaceEmail
        ? ({ ...navigationState, email: workspaceEmail } satisfies WorkspaceLocationState)
        : navigationState,
    });
  }

  return (
    <DropdownMenuContent side="top" align="start" sideOffset={12} className="w-72 max-w-[calc(100vw-2rem)] rounded-2xl p-2">
      <DropdownMenuLabel className="flex items-center gap-3 px-3 py-2 font-normal">
        <Avatar aria-hidden="true" size="lg">
          <AvatarFallback className="bg-secondary-fixed-dim text-sm text-white">{initials}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-text-main">{name}</p>
          <p className="mt-0.5 truncate text-xs text-muted">Your workspace</p>
        </div>
      </DropdownMenuLabel>
      <DropdownMenuSeparator className="mx-3 my-1" />
      <DropdownMenuItem onSelect={openSettings} disabled={signingOut} className={itemClassName}>
        <Settings aria-hidden="true" className="size-4 text-muted" />
        Settings
      </DropdownMenuItem>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger disabled={signingOut} className={itemClassName}>
          <MessageSquare aria-hidden="true" className="size-4 text-muted" />
          Feedback
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="max-w-64 rounded-xl p-4">
          <DropdownMenuLabel className="p-0 text-sm font-medium">Feedback</DropdownMenuLabel>
          <p className="mt-2 text-xs leading-5 text-muted">Have an idea or spotted an issue? Feedback submission is coming soon.</p>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSeparator className="mx-3 my-1" />
      <DropdownMenuItem
        disabled={signingOut}
        className={itemClassName}
        onSelect={(event) => {
          event.preventDefault();
          if (signingOut) return;
          setSigningOut(true);
          void logout();
        }}
      >
        <LogOut aria-hidden="true" className="size-4 text-muted" />
        <span role={signingOut ? "status" : undefined}>{signingOut ? "Logging out…" : "Log out"}</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}
