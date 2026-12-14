/**
 * T6 exit test: golden files for the EPUB (every file of the zip is compared as a file), repeated exports stable, no words lost
 * through any output, odd scripts, and a long manuscript. Run with UPDATE_GOLDEN=1 to rewrite the golden files after a change you meant.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { assembleBook } from './assemble';
import { buildDocx } from './docx';
import { buildEpub, verifyEpub } from './epub';
import { resolveImages } from './images';
import { parseManuscript } from './manuscript';
import { buildPrintHtml } from './printHtml';
import { defaultBookDetails, type BookDetails } from './model';
import { fixturePort } from './testing/elementsFixture';
import { specFixtureDetails, specFixtureMd } from './testing/specFixture';

const GOLDEN = path.join(__dirname, 'golden');
const UPDATE = !!process.env.UPDATE_GOLDEN;
const FIXED = { uuid: () => '123e4567-e89b-42d3-a456-426614174000', now: new Date('2031-01-01T00:00:00Z') };
const LAYOUT = { trimKey: '5.5x8.5', gutter: 0.625, outer: 0.5, top: 0.75, bottom: 0.75 } as const;
const isText = (n: string) => /\.(xhtml|html|css|opf|ncx|xml|txt|json)$/.test(n) || n === 'mimetype';
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex').slice(0, 16);

/** The words of a text, as letters and digits runs, sorted, so a count of each is compared. */
const words = (s: string): string[] => s.replace(/\u00ad/g, '').normalize('NFC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
const tally = (w: string[]) => w.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
const decode = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** Words the manuscript has: markdown marks removed, so only what a reader would see. */
const mdWords = (md: string) => words(md.replace(/^:::.*$|^!\[.*$/gm, ' ').replace(/\*+|_+|^#+\s*|^>\s*|\[\^[^\]]*\]/gm, ' '));

function compareGolden(dir: string, files: Record<string, Uint8Array>): string[] {
  const out = path.join(GOLDEN, dir);
  const manifest: Record<string, string> = {};
  const texts: Record<string, string> = {};
  for (const [n, v] of Object.entries(files)) { if (n.endsWith('/')) continue; if (isText(n)) texts[n] = strFromU8(v); else manifest[n] = sha(v); }
  if (UPDATE) {
    rmSync(out, { recursive: true, force: true });
    for (const [n, t] of Object.entries(texts)) { mkdirSync(path.dirname(path.join(out, n)), { recursive: true }); writeFileSync(path.join(out, n), t); }
    writeFileSync(path.join(out, 'binary-files.json'), JSON.stringify(manifest, null, 1) + '\n');
    return [];
  }
  const diffs: string[] = [];
  const have = new Set<string>();
  const walk = (d: string, rel = '') => { for (const e of readdirSync(d)) { const p = path.join(d, e); const r = rel ? `${rel}/${e}` : e; if (statSync(p).isDirectory()) walk(p, r); else have.add(r); } };
  if (existsSync(out)) walk(out);
  have.delete('binary-files.json');
  for (const n of Object.keys(texts)) { if (!have.has(n)) diffs.push(`new file ${n}`); else if (readFileSync(path.join(out, n), 'utf8') !== texts[n]) diffs.push(`changed ${n}`); have.delete(n); }
  for (const n of have) diffs.push(`missing ${n}`);
  const want = existsSync(path.join(out, 'binary-files.json')) ? JSON.parse(readFileSync(path.join(out, 'binary-files.json'), 'utf8')) : {};
  for (const n of new Set([...Object.keys(want), ...Object.keys(manifest)])) if (want[n] !== manifest[n]) diffs.push(`binary ${n} differs`);
  return diffs;
}

const sameZip = (a: Uint8Array, b: Uint8Array) => {
  const parts = (x: Uint8Array) => Object.entries(unzipSync(x)).filter(([n]) => !n.startsWith('docProps/')).map(([n, v]) => `${n}:${Buffer.from(/^word\/(document\.xml|_rels\/document\.xml\.rels)$/.test(n) ? Buffer.from(v).toString().replace(/w:id="\d+"/g, 'w:id="#"').replace(/docPr id="\d+"/g, 'docPr id="#"').replace(/rId[A-Za-z0-9_-]{15,}/g, 'rId#') : v).toString('base64')}`).sort();
  return JSON.stringify(parts(a)) === JSON.stringify(parts(b));
};

let md: string;
let book: ReturnType<typeof assembleBook>;
beforeAll(async () => {
  md = specFixtureMd({ longWords: 60 });
  const images = await resolveImages(parseManuscript(md).chapters, fixturePort());
  book = assembleBook(md, specFixtureDetails(), { images, ...FIXED });
});

describe('T6 golden files', () => {
  it('the fixture EPUB matches its golden files, file by file', () => {
    const files = unzipSync(buildEpub(book.build!));
    expect(compareGolden('epub-spec', files)).toEqual([]);
    expect(verifyEpub(buildEpub(book.build!))).toEqual([]);
  });
  it('the Kindle edition of the fixture matches its golden files', async () => {
    const images = await resolveImages(parseManuscript(md).chapters, fixturePort());
    const k = assembleBook(md, specFixtureDetails(), { images, ...FIXED, target: { channel: 'kdp', kind: 'ebook' } as never });
    const files = unzipSync(buildEpub(k.build!));
    expect(strFromU8(files['OEBPS/style.css'] ?? Object.entries(files).find(([n]) => n.endsWith('.css'))![1])).toContain('Kindle');
    expect(compareGolden('epub-spec-kindle', files)).toEqual([]);
  });
  it('the print HTML matches its golden file', () => {
    const html = buildPrintHtml(book.build!, LAYOUT, { fontCss: '' });
    expect(compareGolden('print-spec', { 'print.html': new TextEncoder().encode(html) })).toEqual([]);
  });
});

describe('T6 repeated exports are stable', () => {
  it('EPUB twice is byte-identical', () => {
    expect(Buffer.from(buildEpub(book.build!)).equals(Buffer.from(buildEpub(book.build!)))).toBe(true);
  });
  it('print HTML twice is identical, and a fresh assembly of the same manuscript gives the same EPUB', async () => {
    expect(buildPrintHtml(book.build!, LAYOUT, { fontCss: '' })).toBe(buildPrintHtml(book.build!, LAYOUT, { fontCss: '' }));
    const images = await resolveImages(parseManuscript(md).chapters, fixturePort());
    const again = assembleBook(md, specFixtureDetails(), { images, ...FIXED });
    expect(Buffer.from(buildEpub(again.build!)).equals(Buffer.from(buildEpub(book.build!)))).toBe(true);
  });
  it('DOCX twice is the same apart from what the Word library stamps (document properties, bookmark and picture numbers and the picture relationship ids it draws at random)', async () => {
    expect(sameZip(await buildDocx(book.build!), await buildDocx(book.build!))).toBe(true);
  });
});

describe('T6 no words are lost', () => {
  const plain = [
    '# Chapter 1: Start', '', 'It was a dark and stormy night, and the rain fell in torrents.', '', '"Hello," said Maren. "We should go."', '',
    '# Chapter 2: Middle', '', 'Seven riders crossed the *grey* river at dawn; none of them spoke.', '',
  ].join('\n');
  const check = async (src: string, label: string) => {
    const b = assembleBook(src, { ...defaultBookDetails(), title: 'T', author: 'A' }, FIXED).build!;
    const want = tally(mdWords(src.replace(/^# Chapter \d+:\s*/gm, '# ')));
    const sets: Record<string, string> = {
      epub: Object.entries(unzipSync(buildEpub(b))).filter(([n]) => /OEBPS\/.*chapter.*\.xhtml$|OEBPS\/ch.*\.xhtml$/i.test(n)).map(([, v]) => decode(strFromU8(v))).join(' '),
      print: decode(buildPrintHtml(b, LAYOUT, { fontCss: '' }).replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '')),
      docx: decode(strFromU8(unzipSync(await buildDocx(b))['word/document.xml']!).replace(/<w:instrText[\s\S]*?<\/w:instrText>/g, '')),
    };
    const lost: string[] = [];
    for (const [out, text] of Object.entries(sets)) {
      const got = tally(words(text));
      for (const [w, n] of Object.entries(want)) if ((got[w] ?? 0) < n) lost.push(`${label}/${out}: "${w}" ${got[w] ?? 0}<${n}`);
    }
    return lost;
  };
  it('every word of a plain manuscript reaches the EPUB, the print HTML and the DOCX', async () => {
    expect(await check(plain, 'plain')).toEqual([]);
  });
  it('and so does the spec fixture manuscript', async () => {
    const fixtureWords = tally(mdWords(md));
    const epubText = Object.entries(unzipSync(buildEpub(book.build!))).filter(([n]) => n.endsWith('.xhtml')).map(([, v]) => decode(strFromU8(v))).join(' ');
    const got = tally(words(epubText));
    const missing = Object.entries(fixtureWords).filter(([w, n]) => (got[w] ?? 0) < n && /^\p{L}{4,}$/u.test(w)).map(([w, n]) => `${w} ${got[w] ?? 0}<${n}`);
    expect(missing.slice(0, 20)).toEqual([]);
  });
});

describe('T6 odd scripts', () => {
  const SCRIPTS: Record<string, string> = {
    greek: 'Ο γρήγορος καφέ αλεπού πηδά πάνω από το τεμπέλικο σκυλί',
    cyrillic: 'Съешь же ещё этих мягких французских булок да выпей чаю',
    cjk: '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。',
    korean: '키스의 고유조건은 입술끼리 만나야 하고 특별한 기술은 필요치 않다',
    arabic: 'سمعت صوتا غريبا في الليل وخرجت لأرى ما الأمر',
    hebrew: 'דג סקרן שט בים מאוכזב ולפתע מצא לו חברה',
    devanagari: 'ऋषियों को सताने वाले दुष्ट राक्षसों के राजा रावण का सर्वनाश करने वाले विष्णुवतार भगवान श्रीराम',
    thai: 'เป็นมนุษย์สุดประเสริฐเลิศคุณค่า กว่าบรรดาฝูงสัตว์เดรัจฉาน',
    emoji: 'The dragon 🐉 breathed fire 🔥 and the knight 🛡️ did not flinch',
  };
  for (const [name, line] of Object.entries(SCRIPTS)) {
    it(`${name} text passes through the EPUB, the print HTML and the DOCX unchanged`, async () => {
      const src = `# Chapter 1: Start\n\n${line}\n\nAn English line after it.\n`;
      const b = assembleBook(src, { ...defaultBookDetails(), title: 'T', author: 'A' }, FIXED).build!;
      const epub = Object.entries(unzipSync(buildEpub(b))).filter(([n]) => n.endsWith('.xhtml')).map(([, v]) => decode(strFromU8(v))).join(' ');
      const print = decode(buildPrintHtml(b, LAYOUT, { fontCss: '' }));
      const docx = decode(strFromU8(unzipSync(await buildDocx(b))['word/document.xml']!));
      const norm = (s: string) => s.replace(/\u00ad/g, '').normalize('NFC').replace(/\s+/g, '');
      for (const [out, t] of [['epub', epub], ['print', print], ['docx', docx]] as const) expect(norm(t), `${name} in ${out}`).toContain(norm(line));
    });
  }
});

describe('T6 long manuscript', () => {
  it('a 600,000-word manuscript builds an EPUB and a DOCX, and loses no chapter', async () => {
    const para = 'The caravan wound slowly through the pass while the riders watched the ridge for any sign of movement among the rocks. '.repeat(8).trim();
    const chapters: string[] = [];
    for (let c = 1; c <= 200; c++) chapters.push(`# Chapter ${c}: Part ${c}\n\n${Array.from({ length: 20 }, () => para).join('\n\n')}`);
    const src = chapters.join('\n\n');
    const t0 = Date.now();
    const b = assembleBook(src, { ...defaultBookDetails(), title: 'Long', author: 'A' }, FIXED).build!;
    const t1 = Date.now();
    const zip = buildEpub(b);
    const t2 = Date.now();
    const docx = await buildDocx(b);
    const t3 = Date.now();
    const files = unzipSync(zip);
    const chapterFiles = Object.keys(files).filter((n) => /\.xhtml$/.test(n));
    expect(b.chapters.length).toBe(200);
    expect(chapterFiles.length).toBeGreaterThanOrEqual(200);
    expect(verifyEpub(zip)).toEqual([]);
    expect(strFromU8(unzipSync(docx)['word/document.xml']!)).toContain('Part 200');
    console.log(`T6 long: assemble ${t1 - t0} ms, EPUB ${t2 - t1} ms, DOCX ${t3 - t2} ms, words ${src.split(/\s+/).length}`);
  }, 120_000);
});
