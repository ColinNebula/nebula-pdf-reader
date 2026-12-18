import { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.join(here, '..', 'dist-app');
const ICON = path.join(here, '..', 'build', 'icon.png');
const DEV_URL = process.env.VITE_DEV_SERVER_URL; // set by `npm run electron:dev`
const ORIGIN = 'app://nebula';

// The built app is served from a custom origin instead of file://, which
// browsers treat as opaque and which breaks module workers (pdf.js).
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

let win = null;
let rendererReady = false;
const pendingFiles = [];

const pdfFromArgs = (argv) => argv.slice(1).find((a) => !a.startsWith('-') && /\.pdf$/i.test(a));

async function sendFile(filePath) {
  try {
    const data = await fs.readFile(filePath);
    const payload = { name: path.basename(filePath), data: new Uint8Array(data) };
    if (win && rendererReady) win.webContents.send('open-file', payload);
    else pendingFiles.push(payload);
  } catch (err) {
    dialog.showErrorBox('Could not open file', `${filePath}\n\n${err.message}`);
  }
}

async function chooseFile() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Open PDF',
    filters: [{ name: 'PDF documents', extensions: ['pdf'] }],
    properties: ['openFile'],
  });
  if (!canceled && filePaths[0]) sendFile(filePaths[0]);
}

function buildMenu() {
  const mac = process.platform === 'darwin';
  const template = [
    ...(mac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        // No accelerator: the app handles Ctrl/Cmd+O itself.
        { label: 'Open…', click: chooseFile },
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }],
    },
    {
      label: 'View',
      submenu: [{ role: 'togglefullscreen' }, ...(DEV_URL ? [{ role: 'reload' }, { role: 'toggleDevTools' }] : [])],
    },
    { role: 'windowMenu' },
    {
      label: 'Help',
      submenu: [
        { label: 'Nebula PDF on GitHub', click: () => shell.openExternal('https://github.com/ColinNebula/nebula-pdf-reader') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#0e0c1f',
    title: 'Nebula PDF',
    icon: ICON,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => win.show());
  win.on('closed', () => (win = null));
  win.webContents.on('did-start-loading', () => (rendererReady = false));

  // The app blocks unload while there are unsaved edits; Electron would then
  // silently refuse to close, so ask the user instead.
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Discard changes', 'Keep editing'],
      defaultId: 1,
      cancelId: 1,
      title: 'Unsaved changes',
      message: 'You have edits that have not been saved.',
      detail: 'Close anyway and lose them?',
    });
    if (choice === 0) event.preventDefault(); // proceed with the unload
  });

  // Never navigate away from the app; send links to the system browser.
  const isAppUrl = (url) => url.startsWith(ORIGIN) || (DEV_URL && url.startsWith(DEV_URL));
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.loadURL(DEV_URL ?? `${ORIGIN}/index.html`);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    const file = pdfFromArgs(argv);
    if (file) sendFile(file);
  });

  // macOS delivers file-association opens through this event, possibly before 'ready'.
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    sendFile(filePath);
  });

  ipcMain.on('renderer-ready', () => {
    rendererReady = true;
    for (const f of pendingFiles.splice(0)) win?.webContents.send('open-file', f);
  });

  app.whenReady().then(() => {
    // Read with fs (not net.fetch) so files inside the packaged app.asar resolve too.
    protocol.handle('app', async (request) => {
      let pathname = decodeURIComponent(new URL(request.url).pathname);
      if (pathname === '/') pathname = '/index.html';
      const file = path.normalize(path.join(APP_DIR, pathname));
      if (!file.startsWith(APP_DIR + path.sep)) return new Response('Forbidden', { status: 403 });
      try {
        const body = await fs.readFile(file);
        return new Response(body, {
          headers: { 'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream' },
        });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    });

    // The app needs no special permissions (camera, location, notifications, …).
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));

    if (!DEV_URL) {
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [
              "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
                "img-src 'self' data: blob:; font-src 'self' data: blob:; worker-src 'self' blob:; " +
                "connect-src 'self' data: blob:; object-src 'none'; base-uri 'none'",
            ],
          },
        });
      });
    }

    buildMenu();
    createWindow();
    const file = pdfFromArgs(process.argv);
    if (file) sendFile(file);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
