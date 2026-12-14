import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { importDocxFiles, reviewDocxFiles } from './importDocx';
import { messyDocx } from '../src/shared/importMessy';

describe('importDocxFiles', () => {
  it('writes a same-named .md, avoids clashes and reports bad files', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'imp-'));
    const out = path.join(tmp, 'out');
    require('node:fs').mkdirSync(out);
    const docx = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: 'Hi', bold: true })] })] }] }));
    const good = path.join(tmp, 'Story.docx');
    writeFileSync(good, docx);
    const bad = path.join(tmp, 'Broken.docx');
    writeFileSync(bad, 'nope');

    const first = await importDocxFiles(out, [good, bad]);
    expect(first.created).toEqual([path.join(out, 'Story.md')]);
    expect(first.failed).toHaveLength(1);
    expect(readFileSync(first.created[0], 'utf8')).toBe('# **Hi**\n');
    expect(existsSync(path.join(out, 'Broken.md'))).toBe(false);

    const second = await importDocxFiles(out, [good]);
    expect(second.created).toEqual([path.join(out, 'Story (2).md')]);
  });

  it('T4: reviews a messy file without writing, then imports it with the decisions, its pictures and a report', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'imp4-'));
    const out = path.join(tmp, 'out');
    require('node:fs').mkdirSync(out);
    const src = path.join(tmp, 'Messy.docx');
    writeFileSync(src, messyDocx());

    const rev = await reviewDocxFiles([src]);
    expect(rev.failed).toEqual([]);
    expect(require('node:fs').readdirSync(out)).toEqual([]); // reading wrote nothing
    const f = rev.files[0]!;
    expect(f.words.match).toBe(true);
    expect(f.ask.map((i) => i.text.slice(0, 9))).toEqual(expect.arrayContaining(['Chapter 3', '12', 'The After', '(3 blank ', 'This whol']));
    expect(f.ask.every((i) => i.byStyle === false && (i.confidence !== 'high' || i.kind === 'demote'))).toBe(true);
    expect(f.sure).toBeGreaterThanOrEqual(5); // Title, Chapter 1, Chapter 2 and three scene breaks are not asked about

    const twelve = f.ask.find((i) => i.text === '12')!;
    const res = await importDocxFiles(out, [src], { [src]: { [twelve.id]: true } });
    expect(res.failed).toEqual([]);
    expect(res.created).toEqual([path.join(out, 'Messy.md')]);
    const md = readFileSync(res.created[0]!, 'utf8');
    expect(md).toMatch(/^# 12$/m); // the decision was used
    expect(md).toMatch(/^# Chapter 1$/m);
    expect(md).toContain('![A map of the old river](Messy images/image1.png)');
    expect(existsSync(path.join(out, 'Messy images', 'image1.png'))).toBe(true);
    expect(res.reports).toEqual([path.join(out, 'Messy - Import report.md')]);
    const report = readFileSync(res.reports![0]!, 'utf8');
    expect(report).toContain('Nothing was lost.');
    expect(report).toMatch(/\| \d+ \| low \| 12 \|.*made a chapter/);
    expect(report).toMatch(/\| low \| \(3 blank paragraphs\).*left as text/);
    expect(report).toContain('Not imported');
    expect(res.summaries![0]).toMatch(/^Messy\.docx: \d+ chapters, 3 scene breaks$/);

    // a second import of the same file doesn't overwrite: the name, the picture folder and the report all move on together
    const again = await importDocxFiles(out, [src]);
    expect(again.created).toEqual([path.join(out, 'Messy (2).md')]);
    expect(readFileSync(again.created[0]!, 'utf8')).toContain('Messy (2) images/image1.png');
    expect(existsSync(path.join(out, 'Messy (2) images', 'image1.png'))).toBe(true);
    expect(again.reports![0]).toBe(path.join(out, 'Messy (2) - Import report.md'));
  });
});
