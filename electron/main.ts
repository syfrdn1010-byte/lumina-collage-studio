import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

let mainWindow: BrowserWindow | null = null;

function getPresetsDir(): string {
  return path.join(app.getPath('userData'), 'presets');
}

async function ensurePresetsDir(): Promise<string> {
  const dir = getPresetsDir();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

function sendMenuAction(action: string): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('menu:action', action);
  }
}

function buildAppMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Impor Template PSD / PDF…',
          accelerator: 'CmdOrCtrl+I',
          click: () => sendMenuAction('import-template'),
        },
        {
          label: 'Tambah Foto ke Galeri…',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendMenuAction('add-photos'),
        },
        { type: 'separator' },
        {
          label: 'Simpan sebagai Preset…',
          accelerator: 'CmdOrCtrl+S',
          click: () => sendMenuAction('save-preset'),
        },
        {
          label: 'Ekspor Cetak 300 DPI…',
          accelerator: 'CmdOrCtrl+E',
          click: () => sendMenuAction('export-print'),
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        {
          label: 'Undo',
          accelerator: 'CmdOrCtrl+Z',
          click: () => sendMenuAction('undo'),
        },
        {
          label: 'Redo',
          accelerator: 'CmdOrCtrl+Shift+Z',
          click: () => sendMenuAction('redo'),
        },
        { type: 'separator' },
        {
          label: 'Tambah Slot Foto Baru',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => sendMenuAction('add-slot'),
        },
        {
          label: 'Tambah Layer Teks',
          accelerator: 'CmdOrCtrl+T',
          click: () => sendMenuAction('add-text'),
        },
        {
          label: 'Hapus Elemen Terpilih',
          accelerator: 'Backspace',
          click: () => sendMenuAction('delete-selected'),
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+=',
          click: () => sendMenuAction('zoom-in'),
        },
        {
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          click: () => sendMenuAction('zoom-out'),
        },
        {
          label: 'Fit Canvas to Screen',
          accelerator: 'CmdOrCtrl+0',
          click: () => sendMenuAction('zoom-fit'),
        },
        { type: 'separator' },
        {
          label: 'Tampilkan Bleed & Crop Marks',
          accelerator: 'CmdOrCtrl+;',
          click: () => sendMenuAction('toggle-guides'),
        },
        { type: 'separator' },
        { role: 'toggleDevTools' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? [{ type: 'separator' as const }, { role: 'front' as const }] : []),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1120,
    minHeight: 700,
    backgroundColor: '#161618',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 15 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  if (!app.isPackaged && process.env.NODE_ENV !== 'production') {
    try {
      await mainWindow.loadURL(devUrl);
    } catch {
      await mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    }
  } else {
    await mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:info', async () => {
    const presetsDir = await ensurePresetsDir();
    return {
      isElectron: true,
      platform: process.platform,
      arch: process.arch,
      presetsDir,
      version: app.getVersion(),
    };
  });

  ipcMain.handle('presets:list', async () => {
    const dir = await ensurePresetsDir();
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const presets: unknown[] = [];
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.json')) {
        try {
          const raw = await fs.readFile(path.join(dir, entry.name), 'utf-8');
          presets.push(JSON.parse(raw));
        } catch {
          // Ignore malformed preset files
        }
      }
    }
    return presets;
  });

  ipcMain.handle('presets:save', async (_event, preset: { id: string }) => {
    const dir = await ensurePresetsDir();
    const safeId = preset.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = path.join(dir, `${safeId}.json`);
    await fs.writeFile(filePath, JSON.stringify(preset, null, 2), 'utf-8');
    return { ok: true, filePath };
  });

  ipcMain.handle('presets:delete', async (_event, presetId: string) => {
    const dir = await ensurePresetsDir();
    const safeId = presetId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = path.join(dir, `${safeId}.json`);
    try {
      await fs.unlink(filePath);
    } catch {
      // Already deleted
    }
    return { ok: true };
  });

  ipcMain.handle('presets:openFolder', async () => {
    const dir = await ensurePresetsDir();
    await shell.openPath(dir);
    return { ok: true };
  });

  ipcMain.handle('presets:exportPack', async (_event, payload: { defaultName: string; content: string }) => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Ekspor Paket Preset LuminaCollage',
      defaultPath: payload.defaultName.endsWith('.lcollage.json')
        ? payload.defaultName
        : `${payload.defaultName}.lcollage.json`,
      filters: [{ name: 'LuminaCollage Preset Pack', extensions: ['lcollage.json', 'json'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    await fs.writeFile(filePath, payload.content, 'utf-8');
    return { canceled: false, filePath };
  });

  ipcMain.handle('presets:importPack', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Impor Paket Preset LuminaCollage',
      properties: ['openFile'],
      filters: [{ name: 'LuminaCollage Preset Pack', extensions: ['json', 'lcollage'] }],
    });
    if (canceled || filePaths.length === 0) return { canceled: true };
    const content = await fs.readFile(filePaths[0], 'utf-8');
    return { canceled: false, content, filePath: filePaths[0] };
  });

  ipcMain.handle('dialog:openTemplate', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Pilih Template PSD atau PDF',
      properties: ['openFile'],
      filters: [{ name: 'Template PSD & PDF', extensions: ['psd', 'pdf'] }],
    });
    if (canceled || filePaths.length === 0) return { canceled: true };
    const filePath = filePaths[0];
    const buffer = await fs.readFile(filePath);
    return {
      canceled: false,
      name: path.basename(filePath),
      filePath,
      bytes: new Uint8Array(buffer),
    };
  });

  ipcMain.handle(
    'dialog:saveExport',
    async (_event, payload: { defaultName: string; format: 'png' | 'jpeg' | 'pdf'; bytes: Uint8Array }) => {
      const extMap = { png: 'png', jpeg: 'jpg', pdf: 'pdf' };
      const ext = extMap[payload.format];
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Simpan Hasil Ekspor Cetak',
        defaultPath: payload.defaultName.endsWith(`.${ext}`)
          ? payload.defaultName
          : `${payload.defaultName}.${ext}`,
        filters: [{ name: `${payload.format.toUpperCase()} File`, extensions: [ext] }],
      });
      if (canceled || !filePath) return { canceled: true };
      await fs.writeFile(filePath, Buffer.from(payload.bytes));
      return { canceled: false, filePath };
    },
  );
}

app.whenReady().then(async () => {
  app.setName('LuminaCollage Studio');
  buildAppMenu();
  registerIpcHandlers();
  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
