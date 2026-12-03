import { BookOpen, Check, LogOut, Settings, ShieldCheck } from 'lucide-react';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import type { Role, User } from '@/types';

interface NavUserProps {
  user: User;
  roleLabel: string;
  roles: Role[];
  settingsLabel: string;
  documentationLabel: string;
  logoutLabel: string;
  switchRoleLabel: string;
  onSettings: () => void;
  onDocumentation: () => void;
  onLogout: () => void;
  onSwitchRole: (roleId: string) => void;
}

interface UserIdentityBlockProps {
  user: User;
  roleLabel: string;
  context?: 'sidebar' | 'popover';
}

function UserIdentityBlock({ user, roleLabel, context = 'sidebar' }: UserIdentityBlockProps) {
  const isPopover = context === 'popover';

  return (
    <>
      <Avatar className={cn('shrink-0 rounded-full', isPopover ? 'size-8' : 'size-6')}>
        <AvatarFallback className="rounded-full bg-sidebar-accent text-sm leading-[var(--text-sm--line-height)] font-semibold text-sidebar-foreground">
          {user.avatarInitials}
        </AvatarFallback>
      </Avatar>
      <div
        className={`grid min-w-0 flex-1 text-start ${
          isPopover
            ? 'text-sm text-popover-foreground'
            : 'text-xs text-sidebar-foreground group-data-[collapsible=icon]:hidden'
        }`}
      >
        <span className="truncate font-medium">{user.name}</span>
        <span
          className={`truncate ${
            isPopover ? 'text-muted-foreground' : 'text-sidebar-foreground/80'
          }`}
        >
          {roleLabel}
        </span>
      </div>
    </>
  );
}

const pillClassName =
  'rounded-full bg-sidebar-foreground/5 text-sidebar-foreground hover:bg-sidebar-foreground/10';

export function NavUser({
  user,
  roleLabel,
  roles,
  settingsLabel,
  documentationLabel,
  logoutLabel,
  switchRoleLabel,
  onSettings,
  onDocumentation,
  onLogout,
  onSwitchRole,
}: NavUserProps) {
  const { isMobile, state, setOpenMobile } = useSidebar();
  const availableRoles = user.availableRoles ?? roles;
  const canSwitchRole = availableRoles.length > 1;
  const selectAction = (action: () => void) => {
    action();
    if (isMobile) setOpenMobile(false);
  };
  const navigationActions = [
    { label: settingsLabel, Icon: Settings, action: onSettings },
    { label: documentationLabel, Icon: BookOpen, action: onDocumentation },
  ];
  const accountLabel = `${user.name}, ${roleLabel}`;

  return (
    <SidebarMenu className="flex-row items-center">
      <SidebarMenuItem className="min-w-0 flex-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              aria-label={accountLabel}
              tooltip={
                isMobile
                  ? undefined
                  : {
                      children: accountLabel,
                      hidden: false,
                      side: state === 'collapsed' ? 'right' : 'top',
                    }
              }
              className={cn(
                pillClassName,
                'h-9 gap-1.5 px-1.5 py-0 data-[state=open]:bg-sidebar-foreground/10 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0!',
              )}
            >
              <UserIdentityBlock user={user} roleLabel={roleLabel} />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg border border-border outline-none"
            side={isMobile ? 'bottom' : 'right'}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm leading-[var(--text-sm--line-height)]">
                <UserIdentityBlock user={user} roleLabel={roleLabel} context="popover" />
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {canSwitchRole && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <ShieldCheck />
                    <span>{switchRoleLabel}</span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="min-w-48">
                    {availableRoles.map((role) => {
                      const isActive = role.id === user.role;
                      return (
                        <DropdownMenuItem
                          key={role.id}
                          disabled={isActive}
                          onSelect={() => {
                            if (!isActive) selectAction(() => onSwitchRole(role.id));
                          }}
                        >
                          <span className="truncate">{role.name}</span>
                          {isActive && <Check className="ml-auto" />}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              {navigationActions.map(({ label, Icon, action }) => (
                <DropdownMenuItem key={label} onSelect={() => selectAction(action)}>
                  <Icon />
                  <span>{label}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => selectAction(onLogout)}>
              <LogOut />
              <span>{logoutLabel}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
      {(isMobile || state === 'expanded') &&
        [...navigationActions, { label: logoutLabel, Icon: LogOut, action: onLogout }].map(
          ({ label, Icon, action }) => (
            <SidebarMenuItem key={label} className="shrink-0">
              <SidebarMenuButton
                aria-label={label}
                tooltip={isMobile ? undefined : { children: label, hidden: false, side: 'top' }}
                className={cn(pillClassName, 'size-9 justify-center p-0')}
                onClick={() => selectAction(action)}
              >
                <Icon />
              </SidebarMenuButton>
            </SidebarMenuItem>
          ),
        )}
    </SidebarMenu>
  );
}
