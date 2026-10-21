import { Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AppShell } from '@/components/app-shell';
import { LogoMark } from '@/components/logo';
import { useTheme } from '@/components/theme-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAuth } from '@/context/auth';
import { ApplicationPage } from '@/pages/application-page';
import { AuthPage } from '@/pages/auth-page';
import { BoardPage } from '@/pages/board-page';
import { ContactsPage } from '@/pages/contacts-page';
import { DashboardPage } from '@/pages/dashboard-page';
import { InterviewsPage } from '@/pages/interviews-page';
import { SettingsPage } from '@/pages/settings-page';

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <LogoMark className="size-12 animate-pulse" />
    </div>
  );
}

export default function App() {
  const { user, loading } = useAuth();
  const { resolved } = useTheme();

  return (
    <TooltipProvider>
      {loading ? (
        <Splash />
      ) : !user ? (
        <Routes>
          <Route path="*" element={<AuthPage />} />
        </Routes>
      ) : (
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<DashboardPage />} />
            <Route path="board" element={<BoardPage />} />
            <Route path="applications/:id" element={<ApplicationPage />} />
            <Route path="interviews" element={<InterviewsPage />} />
            <Route path="contacts" element={<ContactsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      )}

      <Toaster
        theme={resolved}
        position="bottom-right"
        toastOptions={{
          style: {
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            background: 'var(--popover)',
            color: 'var(--popover-foreground)',
            fontFamily: 'var(--font-sans)',
          },
        }}
      />
    </TooltipProvider>
  );
}
