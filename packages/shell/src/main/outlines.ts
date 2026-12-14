import { nodeFs } from '@cadrel/write/electron/nodeFs';
import { listOutlines, readOutline, type AgentContext } from '@cadrel/write/src/shared/agent/tools';
import type { OutlineSource } from '@cadrel/market-library';
import { ProjectDocs } from './projectDocs';

/** The outline documents in the Studio's projects folder, for Market's keyword suggestions. The projects folder is asked for each time, since the person can move it. */
export function projectOutlines(root: () => string): OutlineSource {
  const ctx = (): AgentContext => ({ fs: nodeFs, root: root(), agent: 'cadrel', agentName: 'Cadrel' });
  return {
    list: async () => (await listOutlines(ctx())).map((o) => ({ project: o.project, file: o.file, title: o.title, words: o.words })),
    read: async (ref) => (await readOutline(ctx(), ref.project, ref.file).catch(() => null))?.text ?? null
  };
}

/** Whether a Write folder in the projects folder has an outline document (for the production template's *Chapter outline* task). */
export function folderHasOutline(root: () => string): (folder: string) => Promise<boolean> {
  // An outline counts once it has something in it: an empty file made to start one does not tick the task. A file the author chose by hand as the outline counts the same way.
  return async (folder) => {
    if ((await listOutlines({ fs: nodeFs, root: root(), agent: 'cadrel', agentName: 'Cadrel' }, folder)).some((o) => o.words >= 50)) return true;
    const chosen = (await new ProjectDocs(root).designations(folder)).outline;
    const text = chosen ? (await new ProjectDocs(root).read(chosen.folder, chosen.file))?.text : null;
    return !!text && (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length >= 50;
  };
}
