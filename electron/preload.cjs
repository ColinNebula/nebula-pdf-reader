// Runs in an isolated, sandboxed context. Exposes only the narrow API the app needs.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nebulaDesktop', {
  platform: process.platform,
  // Called with { name, data } whenever the OS asks the app to open a PDF
  // (file association, command line, File > Open). Also tells the main
  // process it can deliver any file that arrived before the UI was ready.
  onOpenFile(callback) {
    ipcRenderer.removeAllListeners('open-file');
    ipcRenderer.on('open-file', (_event, file) => callback(file));
    ipcRenderer.send('renderer-ready');
  },
});
