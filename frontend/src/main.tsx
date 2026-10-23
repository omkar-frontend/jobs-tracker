import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from '@/App';
import { ThemeProvider } from '@/components/theme-provider';
import { AuthProvider } from '@/context/auth';
import '@/index.css';

/*
 * The service worker receives push notifications. It is registered in
 * development too, so notifications can be tried locally; its caching only
 * touches hashed /assets/ files, which the dev server never serves. Failure is
 * silent on purpose: the app works without it, just without notifications.
 */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>,
);
