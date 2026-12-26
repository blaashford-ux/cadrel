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
  /** For an empty page: where a manuscript is linked and set. */
  openFiles: (): Promise<void> => ipcRenderer.invoke('scope:openFiles'),
  /** Format's *Edit in Matter*: the same Book, on the Matter page. */
  openMatter: (): Promise<void> => ipcRenderer.invoke('scope:openMatter'),
  coverFor: (file: string, editionId: string): Promise<boolean> => ipcRenderer.invoke('scope:coverFor', file, editionId),
  openCover: (file: string, editionId: string): Promise<void> => ipcRenderer.invoke('scope:openCover', file, editionId),
  /** The Series or Book a project folder belongs to, shown. */
  openFolder: (folder: string): Promise<void> => ipcRenderer.invoke('scope:openFolder', folder),
  /** Moves a file from another project into the folder given, with its history. */
  moveHere: (file: string, folder: string, keepBoth?: boolean): Promise<void> => ipcRenderer.invoke('scope:moveHere', file, folder, keepBoth === true),
  /** What that move would do, in plain words. */
  movePreview: (file: string, folder: string): Promise<string[]> => ipcRenderer.invoke('scope:movePreview', file, folder),
  onChange: (cb: (scope: ScopeView) => void): (() => void) => {
    const h = (_e: unknown, v: ScopeView) => cb(v);
    ipcRenderer.on('scope:changed', h);
    return () => ipcRenderer.removeListener('scope:changed', h);
  }
});
