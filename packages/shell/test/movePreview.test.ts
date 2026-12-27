import { describe, expect, it } from 'vitest';
import { movePreview } from '../src/shared/movePreview';

const tree = { projects: [{ id: 'a', parentId: null, name: 'A' }, { id: 'b', parentId: null, name: 'B' }], links: [{ module: 'write', ref: 'A', projectId: 'a' }, { module: 'write', ref: 'B', projectId: 'b' }] } as never;
const people = { available: true, studioId: 's', people: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Ben' }], teams: [], assignments: [
  { id: '1', subject: { kind: 'person', id: 'p1' }, scope: { kind: 'project', id: 'a' } },
  { id: '2', subject: { kind: 'person', id: 'p2' }, scope: { kind: 'project', id: 'b' } }
] } as never;
const vault = { available: true, people: [{ id: 'p1', name: 'Ann' }], entries: [{ path: 'A/x.md', lock: { personId: 'p1' } }] } as never;

describe('the preview of a move', () => {
  it('says what is checked out and who gains or loses access', () => {
    expect(movePreview({ tree, people, vault, paths: ['A/x.md'], toFolder: 'B' })).toEqual(['A/x.md is checked out by Ann', 'Gains access: Ben', 'Loses access: Ann']);
    expect(movePreview({ tree: null, people: null, vault: null, paths: ['A/x.md'], toFolder: 'B' })).toEqual([]);
  });
});
