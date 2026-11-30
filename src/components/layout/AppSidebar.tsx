import { useSidebar } from "@/components/ui/sidebar-context";
import { NavLink, useLocation } from "react-router-dom";
import { LayoutDashboard, FolderTree, ShieldCheck, GitCompare, Settings, MessageSquareCode, Trash2, Users } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

const items = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard },
  { title: "Repository Analysis", url: "/repository", icon: FolderTree },
  { title: "Compatibility Report", url: "/compatibility", icon: ShieldCheck },
  { title: "Change Analyzer", url: "/changes", icon: GitCompare },
  { title: "Ask the Code", url: "/ask", icon: MessageSquareCode },
  { title: "Unused Code Review", url: "/dead-code", icon: Trash2 },
  { title: "Ownership Map", url: "/ownership", icon: Users },
];

const secondary = [{ title: "Settings", url: "/settings", icon: Settings }];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();

  const isActive = (path: string) =>
    path === "/" ? location.pathname === "/" : location.pathname.startsWith(path);

  return (
    <Sidebar collapsible="icon" className="border-r border-border bg-sidebar">
      <SidebarContent className="bg-sidebar">
        {/* Brand header â€” GitHub/Vercel compact style */}
        <div className="flex items-center gap-3 px-3.5 py-4 border-b border-border">
          <img src="/favicon.svg" alt="" className="h-9 w-9 shrink-0 rounded-lg" />
          {!collapsed && (
            <div className="min-w-0 flex items-center gap-1.5">
              <span className="truncate text-base font-semibold text-foreground">CODEMIRE</span>
            </div>
          )}
        </div>

        <SidebarGroup>
          {!collapsed && (
            <SidebarGroupLabel className="text-[10px] uppercase font-mono tracking-wider text-muted-foreground font-semibold px-3">
              Platform
            </SidebarGroupLabel>
          )}
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActive(item.url)}
                    tooltip={item.title}
                    className="h-8 text-xs font-medium rounded-md data-[active=true]:bg-accent data-[active=true]:text-foreground data-[active=true]:font-semibold"
                  >
                    <NavLink to={item.url} end={item.url === "/"}>
                      <item.icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.title}</span>
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="mt-auto border-t border-border/50">
          {!collapsed && (
            <SidebarGroupLabel className="text-[10px] uppercase font-mono tracking-wider text-muted-foreground font-semibold px-3">
              Configuration
            </SidebarGroupLabel>
          )}
          <SidebarGroupContent>
            <SidebarMenu>
              {secondary.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActive(item.url)}
                    tooltip={item.title}
                    className="h-8 text-xs font-medium rounded-md"
                  >
                    <NavLink to={item.url}>
                      <item.icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.title}</span>
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
