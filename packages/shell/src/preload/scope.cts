import { contextBridge, ipcRenderer } from 'electron';
import type { ScopeView } from '../shared/api';

/**
 * Added to the preload of every module view (Write, Market, Finance) when the shell builds them: the Project and Book the app is showing
 * (docs/UI-MODEL.md). A module reads it and is told when it changes; it cannot change it, so the shell's page is the one place a person
 * chooses. Market can also keep a category or a comp with the Series in view (`save`); the shell refuses that from any other view. A module run on its own (outside Cadrel) has no `cadrelScope`, and treats that as "no scope: show everything".
 */
contextBridge.exposeInMainWorld('cadrelScope', {
  get: (): Promise<ScopeView> => ipcRenderer.invoke('scope:get'),
  /** Keeps a Market category (`market`, its key) or a comparable title (`comp`, its ASIN) with the Series Cadrel is showing. */
  save: (module: 'market' | 'comp', ref: string): Promise<{ ok: boolean; project?: string | null; error?: string }> => ipcRenderer.invoke('scope:save', module, ref),
  /** Write's Export button: the book's export and design are the Format page's. */
  openFormat: (): Promise<void> => ipcRenderer.invoke('scope:openFormat'),
  /** For an empty page: where a manuscript is linked and set. */
  openFiles: (): Promise<void> => ipcRenderer.invoke('scope:openFiles'),
  onChange: (cb: (scope: ScopeView) => void): (() => void) => {
    const h = (_e: unknown, v: ScopeView) => cb(v);
    ipcRenderer.on('scope:changed', h);
    return () => ipcRenderer.removeListener('scope:changed', h);
  }
});
