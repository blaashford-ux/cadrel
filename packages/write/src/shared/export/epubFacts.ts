/**
 * What the accessibility and store rules need to know about a finished EPUB (docs/FORMAT-PLAN.md, F7): read from the bytes the export just made, so the
 * rules run on the file as it is and not on what the build meant to make. This is a reader for the EPUBs Write itself writes (a regular package, quoted
 * attributes), not a general EPUB parser: Cadrel's Preflight (which reads any EPUB) has its own, thorough one.
 */
import { unzipSync } from 'fflate';
import { imageInfo, type ChecksInput, type EpubExtra, type EpubFacts } from '@cadrel/kernel';

const dec = new TextDecoder();
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? unesc(m[2] ?? m[3] ?? '') : null;
};
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');

export function extractChecksInput(bytes: Uint8Array): Omit<ChecksInput, 'book'> | null {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    return null;
  }
  const text = (n: string) => (files[n] ? dec.decode(files[n]) : undefined);
  const opfPath = /full-path\s*=\s*"([^"]+)"/.exec(text('META-INF/container.xml') ?? '')?.[1];
  const opfText = opfPath ? text(opfPath) : undefined;
  if (!opfPath || !opfText) return null;
  const base = dirOf(opfPath);

  const meta = (re: RegExp) => [...opfText.matchAll(re)].map((m) => unesc(m[1]!.trim())).filter(Boolean);
  const metaProperties: Record<string, string[]> = {};
  for (const m of opfText.matchAll(/<meta\b([^>]*)>([\s\S]*?)<\/meta>/g)) {
    const prop = attr(m[1]!, 'property');
    if (prop) (metaProperties[prop] ??= []).push(unesc(m[2]!.replace(/<[^>]+>/g, '').trim()));
  }
  const items = [...opfText.matchAll(/<item\b([^>]*?)\/?>/g)].map((m) => ({ id: attr(m[1]!, 'id') ?? '', href: attr(m[1]!, 'href') ?? '', type: attr(m[1]!, 'media-type') ?? '', props: (attr(m[1]!, 'properties') ?? '').split(/\s+/).filter(Boolean) }));
  const byId = new Map(items.map((i) => [i.id, i]));
  const spine = [...opfText.matchAll(/<itemref\b([^>]*?)\/?>/g)].map((m) => attr(m[1]!, 'idref') ?? '');

  const documents: EpubExtra['documents'] = [];
  for (const id of spine) {
    const it = byId.get(id);
    if (!it || !/xhtml|html/.test(it.type)) continue;
    const path = base + it.href;
    const html = text(path);
    if (html === undefined) continue;
    const htmlTag = /<html\b([^>]*)>/i.exec(html)?.[1] ?? '';
    const imgs = [...html.matchAll(/<img\b([^>]*?)\/?>/gi)];
    const links = [...html.matchAll(/<a\b([^>]*)>/gi)].map((m) => attr(m[1]!, 'href') ?? '').filter((h) => /^https?:\/\//i.test(h));
    documents.push({ path, lang: attr(htmlTag, 'lang') ?? attr(htmlTag, 'xml:lang'), imageCount: imgs.length, imagesWithoutAlt: imgs.filter((m) => attr(m[1]!, 'alt') === null || (attr(m[1]!, 'alt') === '' && !/^(presentation|none)$/.test(attr(m[1]!, 'role') ?? ''))).length, externalLinks: links });
  }
  const images: EpubExtra['images'] = [];
  for (const it of items) {
    if (!/^image\//.test(it.type)) continue;
    const data = files[base + it.href];
    if (!data) continue;
    const info = imageInfo(data);
    images.push({ path: base + it.href, bytes: data.length, width: info?.width ?? null, height: info?.height ?? null });
  }

  const navItem = items.find((i) => i.props.includes('nav'));
  const navPath = navItem ? base + navItem.href : null;
  const navText = navPath ? text(navPath) : undefined;
  const landmarks = navText ? [...(/<nav\b[^>]*epub:type\s*=\s*"landmarks"[^>]*>([\s\S]*?)<\/nav>/i.exec(navText)?.[1] ?? '').matchAll(/<a\b[^>]*epub:type\s*=\s*"([^"]+)"/gi)].map((m) => m[1]!) : [];

  const opf: NonNullable<EpubFacts['opf']> = {
    path: opfPath,
    wellFormed: true,
    version: /<package\b[^>]*\bversion\s*=\s*"([^"]+)"/.exec(opfText)?.[1] ?? null,
    title: meta(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/g)[0] ?? null,
    creators: meta(/<dc:creator\b[^>]*>([\s\S]*?)<\/dc:creator>/g),
    language: meta(/<dc:language\b[^>]*>([\s\S]*?)<\/dc:language>/g)[0] ?? null,
    identifiers: meta(/<dc:identifier\b[^>]*>([\s\S]*?)<\/dc:identifier>/g),
    publisher: meta(/<dc:publisher\b[^>]*>([\s\S]*?)<\/dc:publisher>/g)[0] ?? null,
    modified: null,
    series: null,
    seriesIndex: null,
    manifest: items.map((i) => ({ id: i.id, href: i.href, mediaType: i.type, properties: i.props, present: files[base + i.href] !== undefined })),
    spine: spine.map((idref) => ({ idref, known: byId.has(idref) })),
    duplicateIds: []
  };
  return {
    epub: {
      opf,
      nav: navPath ? { path: navPath, hasToc: !!navText && /epub:type\s*=\s*"toc"/.test(navText), entries: [], landmarks } : null,
      bytes: bytes.length,
      extra: { metaProperties, documents, images }
    }
  };
}
