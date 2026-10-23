import * as React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { CalendarClock, KanbanSquare, LayoutDashboard, LogOut, Settings, Users } from 'lucide-react';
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

export function AppShell() {
  const { profile, user, signOut } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // A new page starts at the top, not wherever the last one was scrolled to.
  React.useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const handleLogout = async () => {
    await signOut();
    toast('Signed out');
    navigate('/');
  };

  return (
    <div className="relative min-h-dvh">
      <div aria-hidden className="backdrop-grid pointer-events-none absolute inset-x-0 top-0 h-[420px]" />

      <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:gap-3">
          <NavLink to="/" className="shrink-0" aria-label="Callback home">
            <Logo />
          </NavLink>

          <nav className="mx-auto flex items-center gap-0.5 sm:gap-1">
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-full text-sm font-semibold transition-colors',
                    // Icon-only circles on phones; label returns when there's room.
                    'size-9 justify-center sm:size-10 md:size-auto md:px-3.5 md:py-2',
                    isActive
                      ? 'bg-secondary text-secondary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )
                }
              >
                <Icon className="size-[1.1rem]" />
                <span className="hidden md:inline">{label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="Your account" className="text-xs font-bold">
                  {initials(profile?.display_name ?? user?.email ?? '')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-56">
                <DropdownMenuLabel className="truncate text-sm text-foreground">
                  {profile?.display_name ?? 'You'}
                  <span className="block truncate text-xs font-medium text-muted-foreground">{user?.email}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => navigate('/settings')}>
                  <Settings /> Settings
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={handleLogout}>
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <main className="relative mx-auto w-full max-w-7xl px-4 pt-8 pb-20">
        <Outlet />
      </main>
    </div>
  );
}
