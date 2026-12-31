import { contextBridge, ipcRenderer } from 'electron';

export interface DesktopBridge {
  getAppInfo: () => Promise<{
    isElectron: boolean;
    platform: string;
    arch: string;
    presetsDir: string;
    version: string;
  }>;
  listPresets: () => Promise<unknown[]>;
  savePreset: (preset: { id: string }) => Promise<{ ok: boolean; filePath: string }>;
  deletePreset: (presetId: string) => Promise<{ ok: boolean }>;
  openPresetsFolder: () => Promise<{ ok: boolean }>;
  exportPresetPack: (payload: {
    defaultName: string;
    content: string;
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  importPresetPack: () => Promise<{ canceled: boolean; content?: string; filePath?: string }>;
  openTemplateDialog: () => Promise<{
    canceled: boolean;
    name?: string;
    filePath?: string;
    bytes?: Uint8Array;
  }>;
  saveExportFile: (payload: {
    defaultName: string;
    format: 'png' | 'jpeg' | 'pdf';
    bytes: Uint8Array;
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  onMenuAction: (callback: (action: string) => void) => () => void;
}

const bridge: DesktopBridge = {
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  listPresets: () => ipcRenderer.invoke('presets:list'),
  savePreset: (preset) => ipcRenderer.invoke('presets:save', preset),
  deletePreset: (presetId) => ipcRenderer.invoke('presets:delete', presetId),
  openPresetsFolder: () => ipcRenderer.invoke('presets:openFolder'),
  exportPresetPack: (payload) => ipcRenderer.invoke('presets:exportPack', payload),
  importPresetPack: () => ipcRenderer.invoke('presets:importPack'),
  openTemplateDialog: () => ipcRenderer.invoke('dialog:openTemplate'),
  saveExportFile: (payload) => ipcRenderer.invoke('dialog:saveExport', payload),
  onMenuAction: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, action: string) => callback(action);
    ipcRenderer.on('menu:action', listener);
    return () => ipcRenderer.removeListener('menu:action', listener);
  },
};

contextBridge.exposeInMainWorld('luminaDesktop', bridge);
