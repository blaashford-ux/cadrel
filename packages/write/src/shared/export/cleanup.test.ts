import { describe, expect, it } from 'vitest';
import { cleanupNotes, cleanupSummary, scanCleanup } from './cleanup';
import { LITRPG_PLAIN } from './testing/litrpgPlain';
import { parseManuscript } from './manuscript';
import { applySuggestion } from '../review/comments';

const find = (md: string) => scanCleanup('Book.md', md);

describe('pre-format cleanup', () => {
  it('finds the stat sheet, system messages, texts, letter, typed scene break and typed chapter title in a plain LitRPG manuscript', () => {
    const f = find(LITRPG_PLAIN);
    expect(f.map((x) => x.cleanup).sort()).toEqual(['heading', 'letter', 'scene-break', 'stats', 'system', 'texts']);
    const by = (k: string) => f.find((x) => x.cleanup === k)!.note;
    expect(by('stats')).toMatchObject({ kind: 'suggestion', fence: { name: 'stats', arg: 'Character Sheet' }, replacement: 'Name: Kael\nLevel: 1\nSTR: 12\nDEX: 9\nClass: Wanderer' });
    expect(by('stats').quote.split(/\n|\uFFFC/)).toHaveLength(6);
    expect(by('system')).toMatchObject({ kind: 'suggestion', fence: { name: 'system' }, replacement: 'Welcome to the Spire.\nQuest started: Find the key.' });
    expect(by('texts')).toMatchObject({ fence: { name: 'texts' }, replacement: 'Mira: where are you\nKael: on my way\nMira: hurry' });
    expect(by('letter')).toMatchObject({ fence: { name: 'letter' }, replacement: 'Dear Kael,\n\nCome home before the snow closes the pass.\n\nYours,\n\nMira' });
    expect(by('scene-break')).toMatchObject({ kind: 'comment', quote: '~' });
    expect(by('heading')).toMatchObject({ kind: 'comment', quote: 'Chapter 1: Wake' });
  });

  it('accepting the suggestions produces the fences, and the book then parses as elements', () => {
    let md = LITRPG_PLAIN;
    const before = parseManuscript(md);
    expect(JSON.stringify(before.chapters)).not.toMatch(/"t":"stats"|"t":"system"|"t":"texts"|"t":"letter"/);
    // apply each suggestion the way Write does: the quoted lines become the fence (the same text rule as Write's source-level `applySuggestion`)
    for (const n of cleanupNotes(find(LITRPG_PLAIN)).filter((x) => x.fence)) {
      // the notes' plain text marks a line break inside a paragraph with the editor's placeholder; the file has a newline there
      const lines = n.quote.split(/\n|\uFFFC/);
      const at = md.indexOf(lines[0]!);
      expect(at).toBeGreaterThan(-1);
      const out = applySuggestion(md, {
        id: 'x', kind: 'suggestion', file: 'Book.md', body: '', status: 'open', author: '', createdAt: '', updatedAt: '', replies: [],
        anchor: { quote: md.slice(at, md.indexOf(lines[lines.length - 1]!, at) + lines[lines.length - 1]!.length), prefix: '', suffix: '', start: at },
        replacement: n.replacement!, fence: n.fence
      });
      expect(out).not.toBeNull();
      md = out!;
    }
    expect(md).toContain('::: stats Character Sheet\nName: Kael');
    expect(md).toContain('::: system\nWelcome to the Spire.');
    expect(md).toContain('::: texts\nMira: where are you');
    expect(md).toContain('::: letter\nDear Kael,');
    const kinds = JSON.stringify(parseManuscript(md).chapters);
    for (const k of ['stats', 'system', 'texts', 'letter']) expect(kinds, k).toContain(`"${k}"`);
  });

  it('leaves ordinary prose, dialogue and real headings alone', () => {
    const md = '# Chapter 1\n\nHe said: "come here" and she replied: "no".\n\nThe tower rose. It was tall: nine floors, maybe ten.\n\nPart of the road was gone.\n\n## Chapter Two\n\nMore prose here.\n';
    expect(find(md)).toEqual([]);
    expect(cleanupSummary([])).toMatch(/Nothing to clean up/);
  });

  it('needs three stat lines (two numeric) and two speakers; a lone name line is dialogue', () => {
    expect(find('# C\n\nSTR: 12\nDEX: 9\n')).toEqual([]);
    expect(find('# C\n\nMira: hi\nMira: there\nMira: now\n')).toEqual([]);
  });

  it('names the chapter when the same lines appear in more than one', () => {
    const md = '# One\n\n[Level up!]\n\n# Two\n\n[Level up!]\n';
    const f = find(md);
    expect(f).toHaveLength(2);
    expect(f.map((x) => x.note.chapter)).toEqual([0, 1]);
  });

  it('turns a suggestion too long to place into a comment on its first line', () => {
    const long = Array.from({ length: 40 }, (_, i) => `Attribute ${i}: ${i + 100}`).join('\n\n');
    const f = find(`# C\n\n${long}\n`);
    expect(f).toHaveLength(1);
    expect(f[0]!.note.kind).toBe('comment');
    expect(f[0]!.note.body).toMatch(/Too long to wrap/);
  });

  it('summarises what it found', () => {
    expect(cleanupSummary(find(LITRPG_PLAIN))).toMatch(/1 stat sheet, 1 system message, 1 run of text messages, 1 letter, 1 typed scene break, 1 chapter title typed as text\. 4 can be applied/);
  });
});
