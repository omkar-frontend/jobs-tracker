import * as React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { CalendarClock, ChevronsUpDown, KanbanSquare, LayoutDashboard, LogOut, Settings, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/context/auth';
import { cn } from '@/lib/utils';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/board', label: 'Board', icon: KanbanSquare, end: false },
  { to: '/interviews', label: 'Interviews', icon: CalendarClock, end: false },
  { to: '/contacts', label: 'Contacts', icon: Users, end: false },
];

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

function AccountMenu({ compact }: { compact?: boolean }) {
  const { profile, user, signOut } = useAuth();
  const navigate = useNavigate();
  const name = profile?.display_name ?? user?.email ?? '';

  const handleLogout = async () => {
    await signOut();
    toast('Signed out');
    navigate('/');
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <Button variant="ghost" size="icon-sm" aria-label="Your account" className="rounded-full">
            <span className="grid size-7 place-items-center rounded-full bg-muted text-[11px] font-medium text-foreground">{initials(name)}</span>
          </Button>
        ) : (
          <button
            type="button"
            aria-label="Your account"
            className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md p-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-medium">{initials(name)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{profile?.display_name ?? 'You'}</span>
              <span className="block truncate text-xs text-muted-foreground">{user?.email}</span>
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={compact ? 'end' : 'start'} side={compact ? 'bottom' : 'top'} className="min-w-56">
        <DropdownMenuLabel className="truncate">{user?.email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/settings')}>
          <Settings /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={handleLogout}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Sidebar on desktop, a single compact bar on phones. Same four destinations
 * either way; settings and sign-out live in the account menu.
 */
export function AppShell() {
  const { pathname } = useLocation();

  // A new page starts at the top, not wherever the last one was scrolled to.
  React.useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r bg-sidebar md:flex">
        <div className="flex h-14 items-center justify-between px-4">
          <NavLink to="/" aria-label="Callback home"><Logo /></NavLink>
          <ThemeToggle />
        </div>
        <nav className="flex flex-col gap-0.5 px-3 py-2" aria-label="Main">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors',
                  isActive
                    ? 'bg-card font-medium text-foreground shadow-xs ring-1 ring-border'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto border-t p-3">
          <AccountMenu />
        </div>
      </aside>

      <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur md:hidden">
        <NavLink to="/" aria-label="Callback home" className="shrink-0"><Logo /></NavLink>
        <nav className="mx-auto flex items-center gap-0.5" aria-label="Main">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              aria-label={label}
              className={({ isActive }) =>
                cn(
                  'grid size-9 place-items-center rounded-md transition-colors',
                  isActive ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )
              }
            >
              <Icon className="size-[18px]" />
            </NavLink>
          ))}
        </nav>
        <ThemeToggle />
        <AccountMenu compact />
      </header>

      <main className="md:pl-60">
        <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
