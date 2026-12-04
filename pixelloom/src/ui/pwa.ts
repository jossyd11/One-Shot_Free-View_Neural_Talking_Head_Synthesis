/**
 * Installable app: registers the service worker (production builds on HTTPS only, so local
 * development never serves stale files) and shows an "Install" button where the browser offers it.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function setupPwa(installButton: HTMLButtonElement | null): void {
  if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err: unknown) => console.warn('Service worker not registered:', err));
    });
  }
  if (!installButton) return;
  let deferred: InstallPromptEvent | null = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    installButton.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installButton.hidden = true;
  });
  installButton.addEventListener('click', async () => {
    if (!deferred) return;
    const ev = deferred;
    deferred = null;
    installButton.hidden = true;
    await ev.prompt();
    await ev.userChoice.catch(() => undefined);
  });
}
