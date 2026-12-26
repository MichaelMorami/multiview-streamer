import { contextBridge, ipcRenderer } from 'electron';
import type { Snapshot, UiApi } from '../shared/ipc';

const api: UiApi = {
  send: (command) => ipcRenderer.invoke('ui:command', command),
  onSnapshot: (listener) => {
    ipcRenderer.on('ui:snapshot', (_event, snapshot: Snapshot) => listener(snapshot));
    void ipcRenderer.invoke('ui:ready');
  },
  onOpenAdd: (listener) => {
    ipcRenderer.on('ui:open-add', () => listener());
  },
};

contextBridge.exposeInMainWorld('multiview', api);
