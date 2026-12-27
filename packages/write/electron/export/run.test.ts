import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { ExportProgress } from '../../src/shared/api';
import { defaultBookDetails, type BookDetails } from '../../src/shared/export/model';
import { editionFromTemplate, EDITION_TEMPLATES, type Edition } from '../../src/shared/export/editions';
import { storeOfUrl } from '../../src/shared/export/stores';
import { loadCover, omnibusBooks, planExport, planOmnibus, printPreviewExport, runExport, runLorem, runOmnibus, type ExportDeps } from './run';
import { printEditionsToPublish } from '../printEditions';
import { defaultOmnibusRecipe } from '../../src/shared/export/omnibus';
import { verifyEpub } from '../../src/shared/export/epub';

const MD = '/proj/Novels/book.md';
const SRC = '# Chapter 1: One\n\n"Hi," she said.\n\n# Chapter 2: Two\n\nBye.\n';
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function setup(edit: (d: BookDetails) => void = () => undefined, source = SRC) {
  const details = defaultBookDetails({ title: 'The Lost King', author: 'A. Writer', year: 2031 });
  details.export.outputs = { epub: true, pdf: true, docx: true };
  edit(details);
  const files = new Map<string, Uint8Array | string>([[MD, source]]);
  const dirs: string[] = [];
  const pdfCalls: string[] = [];
  const deps: ExportDeps = {
    readText: async (p) => {
      const v = files.get(p);
      if (typeof v !== 'string') throw new Error('ENOENT ' + p);
      return v;
    },
    readBytes: async (p) => {
      const v = files.get(p);
      if (!(v instanceof Uint8Array)) throw new Error('ENOENT ' + p);
      return v;
    },
    writeBytes: async (p, b) => void files.set(p, b),
    mkdirp: async (d) => void dirs.push(d),
    exists: async (p) => files.has(p),
    loadDetails: async () => details,
    buildPdf: async (book, say) => {
      say('Laying out…');
      pdfCalls.push(book.meta.title);
      return { bytes: new Uint8Array([37, 80, 68, 70]), pages: 120, gutter: 0.375, warnings: [] };
    },
    now: () => new Date('2031-05-06T07:08:09Z'),
    uuid: () => 'abc'
  };
  return { deps, files, dirs, details, pdfCalls };
}

describe('runExport', () => {
  it('builds all three outputs into <manuscript folder>/Exports with the skill’s file names', async () => {
    const { deps, files, dirs } = setup();
    const events: ExportProgress[] = [];
    const r = await runExport(MD, deps, (e) => events.push(e));
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(dirs).toEqual(['/proj/Novels/Exports']);
    expect(r.outputs.map((o) => [o.kind, o.path])).toEqual([
      ['epub', '/proj/Novels/Exports/The Lost King - Ebook.epub'],
      ['pdf', '/proj/Novels/Exports/The Lost King - Print Interior.pdf'],
      ['docx', '/proj/Novels/Exports/The Lost King - Ebook.docx']
    ]);
    for (const o of r.outputs) {
      expect(files.has(o.path)).toBe(true);
      expect(o.bytes).toBe((files.get(o.path) as Uint8Array).length);
    }
    expect(r.outputs[1]).toMatchObject({ pages: 120, gutter: 0.375 });
    expect(events.map((e) => e.kind)).toEqual(expect.arrayContaining(['prepare', 'epub', 'pdf', 'docx']));
    expect(events.some((e) => e.message === 'Laying out…')).toBe(true);
  });

  it('the EPUB written is valid and reflects the saved details; the manuscript is read as saved', async () => {
    const { deps, files } = setup((d) => (d.subtitle = 'A Tale'));
    await runExport(MD, deps);
    const epub = unzipSync(files.get('/proj/Novels/Exports/The Lost King - Ebook.epub') as Uint8Array);
    expect(strFromU8(epub['OEBPS/content.opf'])).toContain('A Tale');
    expect(strFromU8(epub['OEBPS/text/chapter1.xhtml'])).toContain('“Hi,”');
  });

  it('only builds the outputs that are ticked', async () => {
    const { deps, files, pdfCalls } = setup((d) => (d.export.outputs = { epub: false, pdf: false, docx: true }));
    const r = await runExport(MD, deps);
    expect(r.outputs.map((o) => o.kind)).toEqual(['docx']);
    expect(pdfCalls).toEqual([]);
    expect([...files.keys()].filter((k) => k.includes('Exports'))).toHaveLength(1);
  });

  it('fails fast, writing nothing, when nothing is ticked, the title/author is missing, or there are no chapters', async () => {
    const none = setup((d) => (d.export.outputs = { epub: false, pdf: false, docx: false }));
    expect((await runExport(MD, none.deps)).errors[0]).toMatch(/at least one output/);
    const notitle = setup((d) => (d.title = ' '));
    const r = await runExport(MD, notitle.deps);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/needs a title/);
    expect(notitle.dirs).toEqual([]);
    const nochap = setup(() => undefined, 'no headings at all');
    expect((await runExport(MD, nochap.deps)).errors[0]).toMatch(/no chapters/);
    expect([...nochap.files.keys()]).toEqual([MD]);
  });

  it('one failing output does not stop the others, and is reported by name', async () => {
    const { deps, files } = setup();
    deps.buildPdf = async () => {
      throw new Error('layout window crashed');
    };
    const r = await runExport(MD, deps);
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual(['PDF: layout window crashed']);
    expect(r.outputs.map((o) => o.kind)).toEqual(['epub', 'docx']);
    expect(files.has('/proj/Novels/Exports/The Lost King - Ebook.epub')).toBe(true);
  });

  it('reports a failure to create or write the output folder instead of throwing', async () => {
    const { deps } = setup();
    deps.mkdirp = async () => {
      throw new Error('EACCES');
    };
    const r = await runExport(MD, deps);
    expect(r.errors[0]).toMatch(/Could not create the output folder .*EACCES/);
  });

  it('honours an absolute output folder', async () => {
    const { deps, dirs } = setup((d) => (d.export.outputDir = 'D:\\Books\\Out'));
    const r = await runExport(MD, deps);
    expect(dirs).toEqual(['D:\\Books\\Out']);
    expect(r.outputs[0].path).toBe('D:\\Books\\Out\\The Lost King - Ebook.epub');
  });

  it('sanitises the title for the file name but not for the book itself', async () => {
    const { deps, files } = setup((d) => (d.title = 'What? A "Story": Part 1'));
    const r = await runExport(MD, deps);
    expect(r.outputs[0].path).toBe('/proj/Novels/Exports/What A Story Part 1 - Ebook.epub');
    const epub = unzipSync(files.get(r.outputs[0].path) as Uint8Array);
    expect(strFromU8(epub['OEBPS/content.opf'])).toContain('<dc:title id="dc-title">What? A &quot;Story&quot;: Part 1</dc:title>');
  });

  it('embeds a valid cover; warns (and skips it) for a missing or non-image cover', async () => {
    const good = setup((d) => (d.export.epub.coverImage = '/covers/c.png'));
    good.files.set('/covers/c.png', PNG);
    good.deps.toJpeg = async () => Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 0, 0, 0, 0]);
    const r = await runExport(MD, good.deps);
    // a PNG is converted: the EPUB's cover is a JPEG, and the person is told
    expect(r.outputs[0].warnings).toEqual(['The PNG cover was converted to a JPEG, which is what Amazon takes.']);
    const names = Object.keys(unzipSync(good.files.get(r.outputs[0].path) as Uint8Array));
    expect(names).toContain('OEBPS/images/cover.jpg');
    expect(names).not.toContain('OEBPS/images/cover.png');

    const bad = setup((d) => (d.export.epub.coverImage = '/covers/c.gif'));
    bad.files.set('/covers/c.gif', Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0, 0, 0, 0, 0, 0]));
    expect((await runExport(MD, bad.deps)).outputs[0].warnings[0]).toMatch(/isn’t a JPEG or PNG/);

    const missing = setup((d) => (d.export.epub.coverImage = '/nope.jpg'));
    const m = await runExport(MD, missing.deps);
    expect(m.outputs[0].warnings[0]).toMatch(/couldn’t be read/);
    expect(m.ok).toBe(true); // a bad cover is a warning, not a failure
  });

  it('carries manuscript warnings through (text before the first heading, excluded chapters, bad links)', async () => {
    const { deps } = setup((d) => {
      d.export.excludedChapters = ['Chapter 2: Two'];
      d.back.links = { enabled: true, heading: '', intro: '', items: [{ label: 'x', url: 'ftp://nope' }] };
    }, 'Stray intro.\n\n' + SRC);
    const r = await runExport(MD, deps);
    expect(r.warnings.some((w) => /before the first Heading 1/.test(w))).toBe(true);
    expect(r.warnings.some((w) => /1 chapter was excluded/.test(w))).toBe(true);
    expect(r.warnings.some((w) => /isn’t a web or email address/.test(w))).toBe(true);
  });

  it('stops between outputs when cancelled', async () => {
    const { deps, files } = setup();
    const ctl = new AbortController();
    const orig = deps.writeBytes;
    deps.writeBytes = async (p, b) => {
      await orig(p, b);
      ctl.abort(); // cancel right after the first file is written
    };
    const r = await runExport(MD, deps, () => undefined, ctl.signal);
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual(['The export was cancelled.']);
    expect(r.outputs.map((o) => o.kind)).toEqual(['epub']);
    expect([...files.keys()].filter((k) => k.includes('Exports'))).toHaveLength(1);
  });

  it('does not touch the manuscript', async () => {
    const { deps, files } = setup();
    await runExport(MD, deps);
    expect(files.get(MD)).toBe(SRC);
  });
});

describe('planExport', () => {
  it('lists the ticked outputs with their full paths and whether each would replace a file', async () => {
    const { deps, files } = setup((d) => (d.export.outputs = { epub: true, pdf: false, docx: true }));
    files.set('/proj/Novels/Exports/The Lost King - Ebook.docx', new Uint8Array(1));
    const plan = await planExport(MD, deps);
    expect(plan.dir).toBe('/proj/Novels/Exports');
    expect(plan.outputs).toEqual([
      { kind: 'epub', path: '/proj/Novels/Exports/The Lost King - Ebook.epub', exists: false },
      { kind: 'docx', path: '/proj/Novels/Exports/The Lost King - Ebook.docx', exists: true }
    ]);
  });
});

describe('runExport with a chapter heading level setting', () => {
  const SRC2 = '# Book Title\n\n## Part One\n\nHello.\n\n## Part Two\n\nBye.\n';

  it('splits chapters at the configured level', async () => {
    const { deps, pdfCalls } = setup((d) => void (d.export.outputs = { epub: false, pdf: true, docx: false }), SRC2);
    let titles: string[] = [];
    deps.buildPdf = async (book) => {
      titles = book.chapters.map((c) => c.title);
      pdfCalls.push('x');
      return { bytes: new Uint8Array([37]), pages: 30, gutter: 0.375, warnings: [] };
    };
    deps.chapterLevel = () => 2;
    const r = await runExport(MD, deps);
    expect(r.errors).toEqual([]);
    expect(titles).toEqual(['Part One', 'Part Two']);
  });

  it('defaults to level 1 when the dependency is absent', async () => {
    const { deps } = setup((d) => void (d.export.outputs = { epub: true, pdf: false, docx: false }), SRC2);
    const r = await runExport(MD, deps);
    expect(r.errors).toEqual([]);
    expect(r.warnings.join(' ')).not.toMatch(/Heading 2/);
  });
});

describe('runExport fonts', () => {
  const only = (kind: 'epub' | 'pdf') => (d: BookDetails) => void (d.export.outputs = { epub: kind === 'epub', pdf: kind === 'pdf', docx: false });
  const files4 = () => ({ 'Regular.ttf': new Uint8Array([1]), 'Italic.ttf': new Uint8Array([2]), 'Bold.ttf': new Uint8Array([3]), 'BoldItalic.ttf': new Uint8Array([4]), 'OFL.txt': new Uint8Array([5]) });

  it('embeds a bundled family in the EPUB and says nothing about it', async () => {
    const { deps, files } = setup((d) => {
      only('epub')(d);
      d.export.epub.font = 'Libre Baskerville';
    });
    let asked = '';
    deps.loadBundledFont = async (f) => ((asked = f), files4());
    const r = await runExport(MD, deps);
    expect(r.errors).toEqual([]);
    expect(asked).toBe('Libre Baskerville');
    expect(r.warnings.join(' ')).not.toMatch(/font/i);
    const zip = unzipSync(files.get(r.outputs[0].path) as Uint8Array);
    expect(Object.keys(zip).filter((n) => n.startsWith('OEBPS/fonts/'))).toHaveLength(5); // four faces and the licence
  });

  it('asks for the heading family too when it differs, and embeds both', async () => {
    const { deps, files } = setup((d) => {
      only('epub')(d);
      d.export.epub.font = 'Libre Baskerville';
      d.export.epub.headingFont = 'Crimson Pro';
    });
    const asked: string[] = [];
    deps.loadBundledFont = async (f) => (asked.push(f), files4());
    const r = await runExport(MD, deps);
    expect(r.errors).toEqual([]);
    expect(asked.sort()).toEqual(['Crimson Pro', 'Libre Baskerville']);
    const zip = unzipSync(files.get(r.outputs[0].path) as Uint8Array);
    expect(Object.keys(zip).filter((n) => n.startsWith('OEBPS/fonts/'))).toHaveLength(10);
  });

  it('a system font in the EPUB is named but not embedded, with a warning', async () => {
    const { deps, files } = setup((d) => {
      only('epub')(d);
      d.export.epub.font = 'Georgia';
    });
    deps.loadBundledFont = async () => files4();
    const r = await runExport(MD, deps);
    expect(r.warnings.join(' ')).toMatch(/“Georgia” is installed on your computer but isn’t embedded in the EPUB/);
    expect(Object.keys(unzipSync(files.get(r.outputs[0].path) as Uint8Array)).some((n) => n.startsWith('OEBPS/fonts/'))).toBe(false);
  });

  it('a PDF font that is not installed falls back to EB Garamond with a warning', async () => {
    const { deps } = setup((d) => {
      only('pdf')(d);
      d.export.pdf.font = 'Papyrus';
    });
    deps.installedFonts = async () => ['Georgia', 'Times New Roman'];
    let used = '';
    deps.buildPdf = async (book) => ((used = book.settings.pdf.font), { bytes: new Uint8Array([37]), pages: 30, gutter: 0.375, warnings: [] });
    const r = await runExport(MD, deps);
    expect(used).toBe('EB Garamond');
    expect(r.warnings.join(' ')).toMatch(/“Papyrus” isn’t installed on this computer/);
  });

  it('an installed PDF font is used as chosen (case-insensitively); an unknown font list never blocks', async () => {
    for (const list of [['georgia'], []]) {
      const { deps } = setup((d) => {
        only('pdf')(d);
        d.export.pdf.font = 'Georgia';
      });
      deps.installedFonts = async () => list;
      let used = '';
      deps.buildPdf = async (book) => ((used = book.settings.pdf.font), { bytes: new Uint8Array([37]), pages: 30, gutter: 0.375, warnings: [] });
      const r = await runExport(MD, deps);
      expect(used).toBe('Georgia');
      expect(r.warnings.join(' ')).not.toMatch(/isn’t installed/);
    }
  });

  it('a bundled PDF font never needs the installed list', async () => {
    const { deps } = setup((d) => {
      only('pdf')(d);
      d.export.pdf.font = 'Crimson Pro';
    });
    deps.installedFonts = async () => ['Georgia'];
    let used = '';
    deps.buildPdf = async (book) => ((used = book.settings.pdf.font), { bytes: new Uint8Array([37]), pages: 30, gutter: 0.375, warnings: [] });
    await runExport(MD, deps);
    expect(used).toBe('Crimson Pro');
  });
});

describe('an omnibus', () => {
  const ONE = '/proj/Series/One.md';
  const TWO = '/proj/Series/Two.md';
  const bookDetails = (title: string, subtitle: string) => {
    const d = defaultBookDetails({ title, author: 'A. Writer', year: 2031 });
    d.subtitle = subtitle;
    d.export.outputs = { epub: true, pdf: false, docx: false };
    d.export.outputDir = 'Exports';
    return d;
  };
  const world = () => {
    const files = new Map<string, Uint8Array | string>([
      [ONE, '# Chapter 1: Waking\n\n"Hi," she said.\n\n# Chapter 2: Rising\n\nShe rose.\n'],
      [TWO, '# Chapter 1: Burning\n\nIt burned.\n']
    ]);
    const details = new Map([[ONE, bookDetails('The Lost King', 'Book One')], [TWO, bookDetails('The Found Queen', 'Book Two')]]);
    const written: string[] = [];
    const deps: ExportDeps = {
      readText: async (p) => {
        const v = files.get(p);
        if (typeof v !== 'string') throw new Error('ENOENT ' + p);
        return v;
      },
      readBytes: async () => {
        throw new Error('none');
      },
      writeBytes: async (p, b) => void (files.set(p, b), written.push(p)),
      mkdirp: async () => undefined,
      exists: async (p) => files.has(p),
      loadDetails: async (p) => details.get(p) ?? defaultBookDetails({ title: 'x', author: 'y' }),
      buildPdf: async () => ({ bytes: new Uint8Array([37, 80, 68, 70]), pages: 10, gutter: 0.375, warnings: [] }),
      now: () => new Date('2031-05-06T07:08:09Z'),
      uuid: () => 'abc'
    };
    return { deps, files, written, details };
  };
  const recipe = { title: 'The Complete Saga', subtitle: 'Books One and Two', author: '', isbn: '', coverImage: '', files: ['Series/One.md', 'Series/Two.md'], outputs: { epub: true, pdf: false, docx: false }, numberBooks: true, bookFront: true, allBackMatter: false };

  it('describes each manuscript from its Book Details, and leaves out any that is not there', async () => {
    const { deps } = world();
    const info = await omnibusBooks('/proj', ['Series/One.md', 'Series/Gone.md', 'Series/Two.md'], deps);
    expect(info.map((b) => [b.path, b.title, b.subtitle, b.author, b.chapters])).toEqual([['Series/One.md', 'The Lost King', 'Book One', 'A. Writer', 2], ['Series/Two.md', 'The Found Queen', 'Book Two', 'A. Writer', 1]]);
  });

  it('builds one EPUB of both books, with the omnibus’s own title, in the first book’s output folder', async () => {
    const { deps, files, written } = world();
    const r = await runOmnibus('/proj', recipe, deps);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.outputs.map((o) => o.path)).toEqual(['/proj/Series/Exports/The Complete Saga - Ebook.epub']);
    expect(written).toEqual(['/proj/Series/Exports/The Complete Saga - Ebook.epub']);
    const epub = unzipSync(files.get(r.outputs[0]!.path) as Uint8Array);
    const opf = strFromU8(epub['OEBPS/content.opf']);
    expect(opf).toContain('The Complete Saga');
    expect(opf).toContain('Books One and Two');
    const text = Object.entries(epub).filter(([n]) => /\.x?html$/.test(n)).map(([, b]) => strFromU8(b)).join('\n');
    for (const t of ['Book One: The Lost King', 'Book Two: The Found Queen', 'Waking', 'Rising', 'Burning']) expect(text).toContain(t);
    expect(text.indexOf('Book One: The Lost King')).toBeLessThan(text.indexOf('Waking'));
    expect(text.indexOf('Rising')).toBeLessThan(text.indexOf('Book Two: The Found Queen'));
  });

  it('plans where it would write, says what is wrong with a recipe in words, and builds nothing for it', async () => {
    const { deps, written } = world();
    const plan = await planOmnibus('/proj', recipe, deps);
    expect(plan.outputs).toEqual([{ kind: 'epub', path: '/proj/Series/Exports/The Complete Saga - Ebook.epub', exists: false }]);
    expect(plan.errors).toEqual([]);
    const bad = await planOmnibus('/proj', { ...recipe, title: '', files: ['Series/One.md'] }, deps);
    expect(bad.errors).toEqual(['An omnibus needs at least two manuscripts. Pick the books to put together.', 'The omnibus needs a title.']);
    const r = await runOmnibus('/proj', { ...recipe, title: '' }, deps);
    expect(r).toMatchObject({ ok: false, errors: ['The omnibus needs a title.'], outputs: [] });
    const missing = await runOmnibus('/proj', { ...recipe, files: ['Series/One.md', 'Series/Gone.md'] }, deps);
    expect(missing.ok).toBe(false);
    expect(missing.errors.join(' ')).toContain('Series/Gone.md could not be read');
    expect(written).toEqual([]);
  });

  it('carries the omnibus’s cover and each book’s own warnings, and never writes a file called for the composed book', async () => {
    const { deps, files, written } = world();
    files.set('C:/art/omni.png', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]));
    deps.readBytes = async (p) => {
      const v = files.get(p);
      if (!(v instanceof Uint8Array)) throw new Error('ENOENT');
      return v;
    };
    deps.toJpeg = async () => Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 0, 0, 0, 0]);
    const r = await runOmnibus('/proj', { ...recipe, coverImage: 'C:/art/omni.png' }, deps);
    expect(r.ok).toBe(true);
    const epub = unzipSync(files.get(r.outputs[0]!.path) as Uint8Array);
    expect(Object.keys(epub).some((n) => /cover\.jpg$/i.test(n))).toBe(true);
    expect(written.every((p) => !p.includes('.omnibus.md'))).toBe(true);
  });
});


describe('a three-book box set', () => {
  const dirOf = (n: number) => `/proj/Saga/Book${n}.md`;
  const mk = (title: string, chapters: string[]) => ({ title, text: chapters.map((c, i) => `# Chapter ${i + 1}: ${c}\n\nText of ${c}.\n`).join('\n') });
  const world = () => {
    const files = new Map<string, Uint8Array | string>([
      [dirOf(1), mk('One', ['Alpha', 'Beta']).text],
      [dirOf(2), mk('Two', ['Gamma', 'Delta']).text],
      [dirOf(3), mk('Three', ['Epsilon']).text]
    ]);
    const details = new Map([1, 2, 3].map((n) => {
      const d = defaultBookDetails({ title: `Saga ${n}`, author: 'A. Writer', year: 2031 });
      d.export.outputs = { epub: true, pdf: false, docx: false };
      d.export.outputDir = 'Exports';
      return [dirOf(n), d] as const;
    }));
    const deps: ExportDeps = {
      readText: async (p) => {
        const v = files.get(p);
        if (typeof v !== 'string') throw new Error('ENOENT ' + p);
        return v;
      },
      readBytes: async () => {
        throw new Error('none');
      },
      writeBytes: async (p, b) => void files.set(p, b),
      mkdirp: async () => undefined,
      exists: async (p) => files.has(p),
      loadDetails: async (p) => details.get(p) ?? defaultBookDetails({ title: 'x', author: 'y' }),
      buildPdf: async () => ({ bytes: new Uint8Array([37]), pages: 1, gutter: 0.375, warnings: [] }),
      now: () => new Date('2031-05-06T07:08:09Z'),
      uuid: () => 'abc'
    };
    return { deps, files };
  };
  const recipe = { ...defaultOmnibusRecipe(), title: 'The Saga', author: '', files: ['Saga/Book1.md', 'Saga/Book2.md', 'Saga/Book3.md'], outputs: { epub: true, pdf: false, docx: false }, contents: 'nested' as const, numbering: 'runOn' as const };
  const read = (files: Map<string, Uint8Array | string>, path: string) => {
    const epub = unzipSync(files.get(path) as Uint8Array);
    return { epub, text: (n: string) => strFromU8(epub[n]!) };
  };

  it('makes a nested Contents with run-on chapter numbers, and passes the EPUB checks', async () => {
    const { deps, files } = world();
    const r = await runOmnibus('/proj', recipe, deps);
    expect(r.errors).toEqual([]);
    const { text } = read(files, r.outputs[0]!.path);
    const nav = text('OEBPS/nav.xhtml');
    expect(nav).toMatch(/Book One: Saga 1<\/a>\s*<ol>[\s\S]*Chapter 1: Alpha[\s\S]*Chapter 2: Beta[\s\S]*<\/ol>\s*<\/li>/);
    expect(nav).toContain('Chapter 3: Gamma');
    expect(nav).toContain('Chapter 5: Epsilon');
    expect((nav.match(/<nav[^>]*epub:type="toc"[\s\S]*?<\/nav>/)![0].match(/<ol>/g) ?? []).length).toBe(4); // the outer list and one under each book
    const ncx = text('OEBPS/toc.ncx');
    expect(ncx).toMatch(/<navPoint id="np1"[^>]*>[\s\S]*<navPoint id="np2"[\s\S]*<\/navPoint>\s*<navPoint id="np3"[\s\S]*<\/navPoint>\s*<\/navPoint>/);
    expect(verifyEpub(files.get(r.outputs[0]!.path) as Uint8Array)).toEqual([]);
  });

  it('is rebuilt from the books as they are now: a change to book 2 reaches the box set, and the numbers still run on', async () => {
    const { deps, files } = world();
    const first = await runOmnibus('/proj', recipe, deps);
    expect(Object.values(read(files, first.outputs[0]!.path).epub).map((b) => strFromU8(b)).join('')).not.toContain('Zeta');
    files.set(dirOf(2), mk('Two', ['Gamma', 'Zeta', 'Delta']).text); // a chapter added to book two
    const again = await runOmnibus('/proj', recipe, deps);
    const { text } = read(files, again.outputs[0]!.path);
    const nav = text('OEBPS/nav.xhtml');
    expect(nav).toContain('Chapter 4: Zeta');
    expect(nav).toContain('Chapter 5: Delta');
    expect(nav).toContain('Chapter 6: Epsilon'); // book three's chapter moved on by one
    expect(nav.indexOf('Zeta')).toBeLessThan(nav.indexOf('Book Three'));
  });

  it('one line per book lists only the books', async () => {
    const { deps, files } = world();
    const r = await runOmnibus('/proj', { ...recipe, contents: 'books' as const }, deps);
    const nav = read(files, r.outputs[0]!.path).text('OEBPS/nav.xhtml');
    expect(nav).toContain('Book Two: Saga 2');
    expect(nav).not.toContain('Gamma');
  });
});

describe('one run, every edition', () => {
  const tpl = (id: string, isbn = '') => ({ ...editionFromTemplate(EDITION_TEMPLATES.find((t) => t.id === id)!, []), isbn });
  const FIVE = () => [tpl('kindle'), tpl('wide'), tpl('pb-6x9'), tpl('hc-6x9'), tpl('lp-6x9')];
  const links = (d: BookDetails) => {
    d.back.links = { enabled: true, heading: '', intro: '', items: [{ label: 'The Lost King', url: 'https://books2read.com/lost', stores: { amazon: 'https://www.amazon.com/dp/B000', kobo: 'https://www.kobo.com/ebook/x' } }] };
    d.back.alsoBy = { enabled: true, heading: '', items: [{ title: 'Book Two', url: 'https://books2read.com/two', blurb: '', stores: { apple: 'https://books.apple.com/us/book/two/id2' } }] };
  };

  it('makes Kindle, Wide, Paperback, Hardcover and Large print, each its own file, each with its own layout', async () => {
    const { deps, files } = setup(links);
    deps.loadEditions = async () => FIVE();
    const laid: { title: string; target?: string; trim: string; size: number; line: number; hard?: boolean; label: string }[] = [];
    deps.buildPdf = async (book) => {
      laid.push({ title: book.meta.title, target: book.target?.kind, trim: book.settings.pdf.trim, size: book.settings.pdf.fontSize, line: book.settings.pdf.lineHeight, hard: book.target?.hardcover, label: JSON.stringify(book.front) });
      return { bytes: new Uint8Array([37, 80, 68, 70]), pages: 120, gutter: 0.375, warnings: [] };
    };
    const r = await runExport(MD, deps);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.outputs.map((o) => [o.edition, o.path.split('/').pop()])).toEqual([
      ['Kindle eBook', 'The Lost King - Kindle eBook.epub'],
      ['Wide eBook', 'The Lost King - Wide eBook.epub'],
      ['Paperback 6 × 9 (KDP)', 'The Lost King - Paperback 6 × 9 (KDP).pdf'],
      ['Hardcover 6 × 9 (KDP)', 'The Lost King - Hardcover 6 × 9 (KDP).pdf'],
      ['Large print 6 × 9 (KDP)', 'The Lost King - Large print 6 × 9 (KDP).pdf']
    ]);
    for (const o of r.outputs) expect(files.has(o.path)).toBe(true);
    expect(laid.map((l) => [l.target, l.size, l.line, l.hard === true])).toEqual([['paperback', 11, 1.25, false], ['hardcover', 11, 1.25, true], ['largePrint', 16, 1.5, false]]);
    expect(laid[2]!.label).toContain('Large Print Edition');
    expect(laid[0]!.label).not.toContain('Large Print');

    // the Kindle EPUB carries no other store's links; the Wide one keeps the universal links
    const hrefsOf = (p: string) => Object.entries(unzipSync(files.get(p) as Uint8Array)).filter(([n]) => n.endsWith('.xhtml')).flatMap(([, b]) => [...strFromU8(b).matchAll(/href="(https?:[^"]+)"/g)].map((m) => m[1]!));
    const kindle = hrefsOf('/proj/Novels/Exports/The Lost King - Kindle eBook.epub');
    expect(kindle).toContain('https://www.amazon.com/dp/B000');
    expect(kindle.map((h) => storeOfUrl(h)).filter((s) => s && s !== 'amazon')).toEqual([]);
    const wide = hrefsOf('/proj/Novels/Exports/The Lost King - Wide eBook.epub');
    expect(wide).toContain('https://books2read.com/lost');
    expect(wide.join(' ')).not.toMatch(/amazon\.com|kobo\.com/);
  });

  it('warns when two print editions share an ISBN, and says which', async () => {
    const { deps } = setup();
    deps.loadEditions = async () => [tpl('pb-6x9', '978-1-4028-9462-6'), tpl('hc-6x9', '9781402894626'), tpl('lp-6x9', '978-0-306-40615-7')];
    const r = await runExport(MD, deps);
    expect(r.warnings.filter((w) => /same ISBN/.test(w))).toEqual(['“Hardcover 6 × 9 (KDP)” and “Paperback 6 × 9 (KDP)” have the same ISBN. KDP needs a different ISBN for each format.']);
  });

  it('plans the same files it makes, with the edition each is', async () => {
    const { deps, files } = setup();
    deps.loadEditions = async () => FIVE();
    const plan = await planExport(MD, deps);
    expect(plan.outputs.map((o) => o.edition)).toEqual(FIVE().map((e) => e.name));
    const r = await runExport(MD, deps);
    expect(plan.outputs.map((o) => o.path)).toEqual(r.outputs.map((o) => o.path));
    expect((await planExport(MD, deps)).outputs.every((o) => o.exists)).toBe(true);
    void files;
    const none = await planExport(MD, deps, undefined, [FIVE()[0]!]);
    expect(none.outputs.map((o) => o.path.split('/').pop())).toEqual(['The Lost King - Ebook.epub']);
  });

  it('names a failing edition, and still makes the rest', async () => {
    const { deps } = setup();
    deps.loadEditions = async () => FIVE();
    let n = 0;
    deps.buildPdf = async () => {
      if (++n === 2) throw new Error('layout window crashed');
      return { bytes: new Uint8Array([37]), pages: 100, gutter: 0.375, warnings: [] };
    };
    const r = await runExport(MD, deps);
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual(['Hardcover 6 × 9 (KDP): layout window crashed']);
    expect(r.outputs.length).toBe(4);
  });
});

describe('runLorem', () => {
  const tpl = (id: string) => editionFromTemplate(EDITION_TEMPLATES.find((t) => t.id === id)!, []);

  it('lays out Lorem Ipsum in place of the manuscript, writes nothing, and leaves the manuscript alone', async () => {
    const { deps, files, dirs } = setup((d) => (d.export.outputs = { epub: true, pdf: false, docx: false }));
    const before = new Map(files);
    const seen: { chapters: string[]; title: string }[] = [];
    deps.buildPdf = async (book) => {
      seen.push({ chapters: book.chapters.map((c) => c.title), title: book.meta.title });
      return { bytes: new Uint8Array([37]), pages: 250, gutter: 0.4, warnings: [] };
    };
    const r = await runLorem(MD, 80_000, deps);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect([r.words, r.chapters]).toEqual([80_000, 32]);
    // the front and back matter come from the book's settings; the chapters are the stand-in's
    expect(seen).toHaveLength(1);
    expect(seen[0].title).toBe('The Lost King');
    expect(seen[0].chapters.filter((t) => /^Chapter \d+$/.test(t))).toHaveLength(32);
    expect(r.outputs).toHaveLength(1);
    expect(r.outputs[0]).toMatchObject({ kind: 'pdf', pages: 250 });
    // no file, no folder, and the real manuscript is as it was
    expect(dirs).toEqual([]);
    expect(files).toEqual(before);
  });

  it('counts each print edition in its own trim and paper, and not the ebooks', async () => {
    const { deps } = setup();
    deps.loadEditions = async () => [tpl('kindle'), tpl('pb-5x8'), tpl('pb-6x9')];
    deps.buildPdf = async (book) => ({ bytes: new Uint8Array([37]), pages: book.settings.pdf.trim === '5x8' ? 400 : 300, gutter: 0.4, warnings: [] });
    const r = await runLorem(MD, 100_000, deps);
    expect(r.outputs.map((o) => [o.edition, o.pages, o.spec?.trim, o.spec?.paper])).toEqual([
      ['Paperback 5 × 8 (KDP)', 400, '5x8', 'cream'],
      ['Paperback 6 × 9 (KDP)', 300, '6x9', 'cream']
    ]);
  });

  it('previews a large print edition in its own type, and gives its page count for the cover', async () => {
    const { deps, details } = setup();
    deps.loadEditions = async () => [tpl('lp-6x9')];
    const sizes: number[] = [];
    deps.buildPreview = async (book) => (sizes.push(book.settings.pdf.fontSize), { pages: 420, problems: [], staleTweaks: [] });
    const proof = await printPreviewExport(MD, deps, details, [1], () => undefined, 'lp-6x9');
    expect(sizes[0]).toBeGreaterThanOrEqual(16);
    expect(proof.laidOut).toMatchObject({ editionId: 'lp-6x9', pages: 420, spec: { kind: 'largePrint', trim: '6x9' } });
    expect((await printPreviewExport(MD, deps, details, [1], () => undefined, 'lp-6x9', 'draft')).laidOut).toBeUndefined();
  });

  it('gives what the Studio publishes for the cover: the pages, trim and paper of each print edition', async () => {
    const { deps } = setup();
    deps.loadEditions = async () => [tpl('pb-6x9')];
    deps.buildPdf = async () => ({ bytes: new Uint8Array([37]), pages: 312, gutter: 0.4, warnings: [] });
    const r = await runLorem(MD, 90_000, deps);
    const found = printEditionsToPublish(MD, '/proj', r.outputs, '2031-05-06T07:08:09Z');
    expect(found?.bookKey).toBe('proj/Novels/book.md');
    expect(found?.made).toMatchObject([{ editionId: 'pb-6x9', pages: 312, spec: { trim: '6x9', paper: 'cream', kind: 'paperback' } }]);
  });

  it('makes the print PDF even when the book has it switched off, and does not run the print preflight', async () => {
    const { deps, pdfCalls } = setup((d) => (d.export.outputs = { epub: true, pdf: false, docx: false }));
    const r = await runLorem(MD, 5000, deps);
    expect(pdfCalls).toHaveLength(1);
    expect(r.outputs[0].validation?.problems ?? []).toEqual([]);
  });

  it('reports a book that cannot be laid out, and makes a bad word count a sensible one', async () => {
    const { deps } = setup((d) => (d.title = ''));
    const bad = await runLorem(MD, 80_000, deps);
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
    const { deps: ok } = setup();
    expect((await runLorem(MD, Number.NaN, ok)).words).toBe(2500);
  });
});

describe('the ebook cover is always a JPEG', () => {
  const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
  const AS_JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 1, 2, 3, 4]);
  const io = (bytes: Uint8Array | null) => ({ readBytes: async () => { if (!bytes) throw new Error('ENOENT'); return bytes; } });

  it('leaves a JPEG as it is', async () => {
    const r = await loadCover(MD, '/c.jpg', { ...io(JPG), toJpeg: async () => { throw new Error('not needed'); } });
    expect(r.cover).toEqual({ bytes: JPG, ext: 'jpg' });
    expect(r.warnings).toEqual([]);
  });
  it('converts a PNG and says so', async () => {
    const r = await loadCover(MD, '/c.png', { ...io(PNG), toJpeg: async () => AS_JPG });
    expect(r.cover).toEqual({ bytes: AS_JPG, ext: 'jpg' });
    expect(r.warnings.join(' ')).toMatch(/converted to a JPEG/);
  });
  it('leaves the cover out, with the reason, when a PNG cannot be converted (never puts a PNG in the book)', async () => {
    for (const toJpeg of [undefined, async () => null, async () => { throw new Error('x'); }]) {
      const r = await loadCover(MD, '/c.png', { ...io(PNG), ...(toJpeg ? { toJpeg } : {}) });
      expect(r.cover).toBeUndefined();
      expect(r.warnings.join(' ')).toMatch(/only takes a JPEG/);
    }
  });
  it('reads a picture from Art by id, converts it, and warns when it is not approved', async () => {
    const art = async (_f: string, id: string) => (id === 'a1' ? { bytes: PNG, version: 3, approved: false, name: 'Front cover' } : null);
    const r = await loadCover(MD, 'art:a1', { ...io(null), artImage: art, toJpeg: async () => AS_JPG });
    expect(r.cover?.ext).toBe('jpg');
    expect(r.warnings.join(' ')).toMatch(/“Front cover” from Art is not approved yet \(version 3 is used\)/);
    const none = await loadCover(MD, 'art:gone', { ...io(null), artImage: art, toJpeg: async () => AS_JPG });
    expect(none.cover).toBeUndefined();
    expect(none.warnings[0]).toMatch(/couldn’t be read/);
    const noArt = await loadCover(MD, 'art:a1', { ...io(null), toJpeg: async () => AS_JPG });
    expect(noArt.cover).toBeUndefined();
  });
  it('puts the JPEG in the EPUB when the cover is a PNG from Art', async () => {
    const { deps } = setup((d) => {
      d.export.outputs = { epub: true, pdf: false, docx: false };
      d.export.epub.coverImage = 'art:a1';
    });
    deps.artImage = async () => ({ bytes: PNG, version: 1, approved: true, name: 'Cover' });
    deps.toJpeg = async () => AS_JPG;
    const r = await runExport(MD, deps);
    expect(r.errors).toEqual([]);
    const zip = unzipSync(deps.readBytes ? (await (async () => { const o = r.outputs[0]; return (await deps.readBytes(o.path, 1e9)); })()) : new Uint8Array());
    expect(Object.keys(zip)).toContain('OEBPS/images/cover.jpg');
    expect(Object.keys(zip)).not.toContain('OEBPS/images/cover.png');
  });
});
