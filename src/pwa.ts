import { useCallback, useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function usePwa() {
  const {
    needRefresh: [needRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW();
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as InstallPromptEvent);
    };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    setInstallEvent(null);
  }, [installEvent]);

  return {
    needRefresh,
    offlineReady,
    dismissOffline: () => setOfflineReady(false),
    update: () => updateServiceWorker(true),
    canInstall: !!installEvent,
    install,
  };
}

interface LaunchParams {
  files: { getFile: () => Promise<File> }[];
}

// Receives PDFs opened through the OS: "Open with" for the installed PWA, or
// file associations / File > Open in the Electron desktop app.
export function useLaunchFiles(onFile: (f: File) => void) {
  useEffect(() => {
    const q = (window as unknown as { launchQueue?: { setConsumer: (cb: (p: LaunchParams) => void) => void } }).launchQueue;
    q?.setConsumer(async (params) => {
      const handle = params.files[0];
      if (handle) onFile(await handle.getFile());
    });
    window.nebulaDesktop?.onOpenFile(({ name, data }) =>
      onFile(new File([data.slice().buffer], name, { type: 'application/pdf' })),
    );
  }, [onFile]);
}
