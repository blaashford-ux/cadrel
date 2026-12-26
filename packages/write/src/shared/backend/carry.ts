// What travels with a file that moves to another project (docs/UX-PLAN.md step 8): its review notes, its manuscript mark, goal, edited-chapter
// marks and rewrite links. The words themselves and their history are moved by whoever moved the file.
import type { FsPort } from '../fsPort';
import { parseReviewFile, serializeReviewFile } from '../review/comments';
import { makeProjects } from './projects';
import { makeReviews } from './reviews';

export interface Carried {
  /** The project folders, and the file's path inside each, "/" separated. */
  fromDir: string;
  fromRel: string;
  toDir: string;
  toRel: string;
}

export async function carryWith(fs: FsPort, m: Carried): Promise<void> {
  const projects = makeProjects(fs);
  const reviews = makeReviews(fs);
  const [from, to] = await Promise.all([projects.readMeta(m.fromDir).catch(() => null), projects.readMeta(m.toDir).catch(() => null)]);
  const same = m.fromDir === m.toDir;

  if (from && to) {
    const was = from.manuscripts.includes(m.fromRel);
    const active = from.activeManuscript === m.fromRel;
    const goal = from.manuscriptGoals[m.fromRel];
    const edited = from.editedChapters[m.fromRel] ?? [];
    const links = from.rewriteLinks.filter((l) => l.original === m.fromRel || l.rewrite === m.fromRel);
    const swap = (p: string) => (p === m.fromRel ? m.toRel : p);
    const goals = { ...from.manuscriptGoals };
    delete goals[m.fromRel];
    const manuscripts = from.manuscripts.filter((p) => p !== m.fromRel);
    if (same) {
      await projects.updateMeta(m.fromDir, {
        manuscripts: was ? [...manuscripts, m.toRel] : manuscripts,
        ...(active ? { activeManuscript: m.toRel } : {}),
        manuscriptGoals: goal ? { ...goals, [m.toRel]: goal } : goals,
        ...(edited.length ? { editedChapters: { [m.fromRel]: [], [m.toRel]: edited } } : {}),
        rewriteLinks: from.rewriteLinks.map((l) => ({ original: swap(l.original), rewrite: swap(l.rewrite) }))
      });
    } else {
      await projects.updateMeta(m.fromDir, {
        manuscripts,
        ...(active ? { activeManuscript: null } : {}),
        manuscriptGoals: goals,
        ...(edited.length ? { editedChapters: { [m.fromRel]: [] } } : {}),
        // a link between two files cannot reach across projects
        rewriteLinks: from.rewriteLinks.filter((l) => !links.includes(l))
      });
      if (was || goal || edited.length)
        await projects.updateMeta(m.toDir, {
          ...(was ? { manuscripts: [...new Set([...to.manuscripts, m.toRel])] } : {}),
          ...(active && !to.activeManuscript ? { activeManuscript: m.toRel } : {}),
          ...(goal ? { manuscriptGoals: { ...to.manuscriptGoals, [m.toRel]: goal } } : {}),
          ...(edited.length ? { editedChapters: { [m.toRel]: edited } } : {})
        });
    }
  }

  for (const r of await reviews.list(m.fromDir)) {
    const file = parseReviewFile(r.text);
    const mine = file?.items.filter((i) => i.file === m.fromRel) ?? [];
    if (!file || !mine.length) continue;
    const moved = mine.map((i) => ({ ...i, file: m.toRel }));
    if (!same) await reviews.save(m.toDir, r.id, serializeReviewFile({ ...file, items: moved }));
    // written directly: saving merges with what is on disk, which would bring the moved notes back
    const rest = file.items.filter((i) => i.file !== m.fromRel);
    await fs.writeText(`${m.fromDir.replace(/[\\/]+$/, '')}/.cadrel/review/${r.id}.json`, serializeReviewFile({ ...file, items: same ? [...rest, ...moved] : rest }));
  }
}
