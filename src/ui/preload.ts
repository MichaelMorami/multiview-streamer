import { contextBridge, ipcRenderer } from 'electron';
import type { Snapshot, UiApi } from '../shared/ipc';
import type { SiteLooks } from '../shared/sites';

const api: UiApi = {
  send: (command) => ipcRenderer.invoke('ui:command', command),
  onSnapshot: (listener) => {
    ipcRenderer.on('ui:snapshot', (_event, snapshot: Snapshot) => listener(snapshot));
    void ipcRenderer.invoke('ui:ready');
  },
  onLooks: (listener) => {
    ipcRenderer.on('ui:looks', (_event, looks: SiteLooks) => listener(looks));
  },
  onOpenAdd: (listener) => {
    ipcRenderer.on('ui:open-add', () => listener());
  },
};

contextBridge.exposeInMainWorld('multiview', api);
