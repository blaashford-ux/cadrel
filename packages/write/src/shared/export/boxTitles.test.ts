import { describe, expect, it } from 'vitest';
import { parseManuscript } from './manuscript';
import { blocksHtml } from './html';

const md = ['# One', '', '::: system Quests', 'Daily', ':::', '', '::: stats Sean', 'Level: 14', ':::', '', '::: texts Juna', 'Juna: hi', ':::', '', '::: letter Home', 'Dear you', ':::', '', '::: notice', 'Plain', ':::', ''].join('\n');

describe('titled boxes', () => {
  const blocks = parseManuscript(md).chapters[0]!.blocks;
  const html = (kindle: boolean) => blocksHtml(blocks, 'ebook', '* * *', { kindle } as Parameters<typeof blocksHtml>[3]);

  it('puts each title in a legend', () => {
    const out = html(false);
    for (const t of ['Quests', 'Sean', 'Juna', 'Home']) expect(out).toContain(`<legend>${t}</legend>`);
    expect(out).toContain('<aside class="box notice"'); // an untitled box is unchanged
  });

  it('uses a title bar in a table on Kindle', () => {
    const out = html(true);
    expect(out).not.toContain('<fieldset');
    expect(out).toContain('<th class="box-title">Quests</th>');
  });
});
