interface Window {
  // Present only inside the Electron desktop shell (see electron/preload.cjs).
  nebulaDesktop?: {
    platform: string;
    onOpenFile: (callback: (file: { name: string; data: Uint8Array }) => void) => void;
  };
}
