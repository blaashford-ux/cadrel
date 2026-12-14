// @vitest-environment jsdom
// F8 exit test, the first half: a plain-text LitRPG manuscript gets cleanup notes (placed through the same code the assistant's notes use), and
// accepting them in the real editor produces the fences.
import { Editor, defaultValueCtx, editorViewCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { $prose, getMarkdown } from '@milkdown/kit/utils';
import { describe, expect, it } from 'vitest';
import { MemoryFs } from '../shared/memoryFs';
import { addNotes, getNotes, type AgentContext } from '../shared/agent/tools';
import { scanCleanup, cleanupNotes } from '../shared/export/cleanup';
import { LITRPG_PLAIN } from '../shared/export/testing/litrpgPlain';
import { parseManuscript } from '../shared/export/manuscript';
import { splitChapters } from '../shared/chapters';
import { makeAnchorV2 } from '../shared/review/anchorV2';
import { flattenMarkdownBlocks } from '../shared/agent/flatten';
import { chapterKeys } from '../shared/chapters';
import { encodeElements } from '../shared/fences';
import { alignPlugins } from './alignPlugin';
import { fencePlugins } from './fencePlugin';
import { reviewApiFor, reviewPlugin } from './reviewPlugin';

describe('F8: cleanup notes become fences when accepted', () => {
  it('places every note, and accepting each suggestion in the editor wraps its paragraphs in the element', async () => {
    const fs = new MemoryFs();
    fs.seed('/books/Novel/.cadrel/project.json', '{"status":"drafting"}');
    fs.seed('/books/Novel/Book.md', LITRPG_PLAIN);
    const ctx: AgentContext = { fs, root: '/books', agent: 'assistant', agentName: 'Assistant', now: () => new Date('2026-01-01T00:00:00Z') };

    const notes = cleanupNotes(scanCleanup('Book.md', LITRPG_PLAIN));
    expect(notes.length).toBe(6);
    const placed = await addNotes(ctx, 'Novel', 'Pre-format cleanup', notes);
    expect(placed.map((r) => (r.ok ? 'ok' : r.error))).toEqual(notes.map(() => 'ok'));
    const stored = await getNotes(ctx, 'Novel');
    expect(stored.filter((n) => n.fence).map((n) => n.fence!.name).sort()).toEqual(['letter', 'stats', 'system', 'texts']);
    expect(stored.every((n) => n.category === 'format')).toBe(true);

    // the editor, with the first chapter's text (chapter notes are looked for in their own chapter)
    const doc = splitChapters(LITRPG_PLAIN, 1);
    const keys = chapterKeys(doc);
    const idx = doc.chapters.findIndex((c) => c.raw.includes('Character Sheet'));
    const chapterMd = doc.chapters[idx]!.raw;
    const editor = await Editor.make()
      .config((c) => c.set(defaultValueCtx, encodeElements(chapterMd)))
      .use(commonmark)
      .use(gfm)
      .use(alignPlugins)
      .use(fencePlugins)
      .use($prose(() => reviewPlugin))
      .create();
    const view = editor.action((c) => c.get(editorViewCtx));
    const api = reviewApiFor(() => view);
    const flat = flattenMarkdownBlocks(chapterMd);
    expect(flat.text).toContain('Character Sheet\uFFFCName: Kael');

    const suggestions = stored.filter((n) => n.fence);
    // set the notes the way the panel does: each anchored in this chapter
    const marks = suggestions.map((n) => {
      const start = flat.text.indexOf(n.quote);
      expect(start, n.quote).toBeGreaterThan(-1);
      return { id: n.id, kind: 'suggestion' as const, anchor: makeAnchorV2(flat.text, flat.blocks, start, start + n.quote.length, keys[idx]!.key) };
    });
    expect(api.setNotes(marks, keys[idx]!.key).detached).toEqual([]);
    for (const n of suggestions) expect(api.replaceWithFence(n.id, n.fence!.name, n.fence!.arg ?? '', n.replacement!), n.fence!.name).toBe(true);

    const out = (await editor.action(getMarkdown())) as string;
    expect(out).toContain('::: stats Character Sheet\nName: Kael\nLevel: 1\nSTR: 12\nDEX: 9\nClass: Wanderer\n:::');
    expect(out).toContain('::: system\nWelcome to the Spire.\nQuest started: Find the key.\n:::');
    expect(out).toContain('::: texts\nMira: where are you\nKael: on my way\nMira: hurry\n:::');
    expect(out).toContain('::: letter\nDear Kael,');
    expect(out).not.toContain('cadrel-fence');
    // and Format reads the saved text as the elements
    const blocks = JSON.stringify(parseManuscript(out).chapters);
    for (const k of ['stats', 'system', 'texts', 'letter']) expect(blocks, k).toContain(`"${k}"`);
    // the suggestion cannot be applied twice: the lines are no longer there
    expect(api.replaceWithFence(suggestions[0]!.id, 'stats', '', 'x')).toBe(false);
  });
});
