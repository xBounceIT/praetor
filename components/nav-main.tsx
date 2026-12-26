import { ChevronRight, type LucideIcon } from 'lucide-react';
import { memo, useState } from 'react';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { View } from '@/types';

export interface SidebarRouteItem {
  title: string;
  view: View;
  icon: LucideIcon;
  isActive: boolean;
  disabled?: boolean;
  disabledTooltip?: string;
}

export interface SidebarModuleItem {
  id: string;
  title: string;
  icon: LucideIcon;
  isActive: boolean;
  items: SidebarRouteItem[];
}

interface NavMainProps {
  label: string;
  items: SidebarModuleItem[];
  onViewChange: (view: View) => void;
}

export const NavMain = memo(function NavMain({ label, items, onViewChange }: NavMainProps) {
  const { isMobile, setOpenMobile, state } = useSidebar();
  const compact = !isMobile && state === 'collapsed';
  const [openOverrides, setOpenOverrides] = useState(() => new Map<string, boolean>());

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarMenu>
        {items.map((item) => (
          <Collapsible
            key={item.id}
            asChild
            open={!compact && (openOverrides.get(item.id) ?? item.isActive)}
            onOpenChange={(isOpen) => {
              // The icon rail identifies sections only. Keep expanded choices intact.
              if (compact) return;
              setOpenOverrides((current) => {
                const next = new Map(current);
                if (isOpen || item.isActive) {
                  next.set(item.id, isOpen);
                } else {
                  next.delete(item.id);
                }
                return next;
              });
            }}
            className="group/collapsible"
          >
            <SidebarMenuItem>
              <CollapsibleTrigger asChild>
                <SidebarMenuButton
                  tooltip={item.title}
                  isActive={item.isActive}
                  aria-disabled={compact || undefined}
                  className="text-sidebar-foreground aria-disabled:pointer-events-auto aria-disabled:cursor-default aria-disabled:opacity-100"
                >
                  <item.icon />
                  <span>{item.title}</span>
                  <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90 motion-reduce:transition-none" />
                </SidebarMenuButton>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <SidebarMenuSub>
                  {item.items.map((subItem) => {
                    const routeButton = (
                      <SidebarMenuSubButton
                        asChild
                        isActive={subItem.isActive}
                        aria-current={subItem.isActive ? 'page' : undefined}
                      >
                        <button
                          type="button"
                          disabled={subItem.disabled}
                          onClick={() => {
                            onViewChange(subItem.view);
                            if (isMobile) setOpenMobile(false);
                          }}
                          className="w-full text-left"
                        >
                          <subItem.icon />
                          <span>{subItem.title}</span>
                        </button>
                      </SidebarMenuSubButton>
                    );

                    return (
                      <SidebarMenuSubItem key={subItem.view}>
                        {subItem.disabled && subItem.disabledTooltip ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="block">{routeButton}</span>
                            </TooltipTrigger>
                            <TooltipContent side="right">{subItem.disabledTooltip}</TooltipContent>
                          </Tooltip>
                        ) : (
                          routeButton
                        )}
                      </SidebarMenuSubItem>
                    );
                  })}
                </SidebarMenuSub>
              </CollapsibleContent>
            </SidebarMenuItem>
          </Collapsible>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
});
