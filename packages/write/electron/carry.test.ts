import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, promises as fsp } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeProjects } from '../src/shared/backend/projects';
import { carryWith } from '../src/shared/backend/carry';
import { nodeFs } from './nodeFs';
import { defaultTemplates } from '../src/shared/projects';

const note = (file: string, id: string) => ({ id, kind: 'comment', file, anchor: { quote: 'a', prefix: '', suffix: '', start: 0 }, body: 'x', status: 'open', author: 'me', createdAt: '2026-01-01', updatedAt: '2026-01-01', replies: [] });

describe('what travels with a moved file', () => {
  it('takes its notes, manuscript mark, goal and marks, and brings them back', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'carry-'));
    const projects = makeProjects(nodeFs);
    const template = defaultTemplates()[0]!;
    const a = (await projects.createProject(root, 'A', template)).path;
    const b = (await projects.createProject(root, 'B', template)).path;
    await fsp.writeFile(path.join(a, 'one.md'), '# x\n');
    await projects.updateMeta(a, { manuscripts: ['one.md'], activeManuscript: 'one.md', editedChapters: { 'one.md': ['x'] } });
    await fsp.mkdir(path.join(a, '.cadrel', 'review'), { recursive: true });
    await fsp.writeFile(path.join(a, '.cadrel', 'review', 'me.json'), JSON.stringify({ version: 1, reviewer: { id: 'me', name: 'Me' }, project: 'A', items: [note('one.md', '1'), note('two.md', '2')] }));
    await carryWith(nodeFs, { fromDir: a, fromRel: 'one.md', toDir: b, toRel: 'one.md' });
    expect((await projects.readMeta(a))!.manuscripts).toEqual([]);
    expect(await projects.readMeta(b)).toMatchObject({ manuscripts: ['one.md'], activeManuscript: 'one.md', editedChapters: { 'one.md': ['x'] } });
    const read = async (d: string) => JSON.parse(await fsp.readFile(path.join(d, '.cadrel', 'review', 'me.json'), 'utf8')).items.map((i: { id: string }) => i.id);
    expect(await read(a)).toEqual(['2']);
    expect(await read(b)).toEqual(['1']);
    await carryWith(nodeFs, { fromDir: b, fromRel: 'one.md', toDir: a, toRel: 'one.md' });
    expect(await projects.readMeta(a)).toMatchObject({ manuscripts: ['one.md'], activeManuscript: 'one.md' });
    expect((await read(a)).sort()).toEqual(['1', '2']);
  });
});
