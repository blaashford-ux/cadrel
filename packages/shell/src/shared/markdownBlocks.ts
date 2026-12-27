/**
 * A small reader for the Markdown that documents here are written in (headings, lists, quotes, rules, paragraphs, bold, italic, code), so a
 * document can be read formatted instead of as raw text. It makes plain data, never HTML, so nothing in a document can run.
 */
export type Inline = { t: 'text'; v: string } | { t: 'b'; v: Inline[] } | { t: 'i'; v: Inline[] } | { t: 'code'; v: string };
export type Block =
  | { t: 'h'; level: 1 | 2 | 3 | 4 | 5 | 6; v: Inline[] }
  | { t: 'p'; v: Inline[] }
  | { t: 'quote'; v: Inline[] }
  | { t: 'ul'; items: Inline[][] }
  | { t: 'ol'; items: Inline[][] }
  | { t: 'hr' }
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] };

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_/g;
  let last = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > last) out.push({ t: 'text', v: s.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: 'code', v: m[1] });
    else if (m[2] !== undefined || m[3] !== undefined) out.push({ t: 'b', v: parseInline((m[2] ?? m[3]) as string) });
    else out.push({ t: 'i', v: parseInline((m[4] ?? m[5]) as string) });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ t: 'text', v: s.slice(last) });
  return out;
}

export function parseMarkdown(md: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ t: 'p', v: parseInline(para.join(' ')) });
    para = [];
  };
  // hidden comments are data, not words: they are never drawn
  const lines = md.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => parseInline(c.trim().replace(/\\\|/g, '|')));
  const isRule = (l = '') => /^\s*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/.test(l);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trimEnd();
    if (line.includes('|') && isRule(lines[i + 1])) {
      flush();
      const table: Block = { t: 'table', head: cells(line), rows: [] };
      for (i += 2; i < lines.length && lines[i]!.includes('|'); i++) table.rows.push(cells(lines[i]!));
      i--;
      blocks.push(table);
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    const li = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (!line.trim()) flush();
    else if (h) (flush(), blocks.push({ t: 'h', level: h[1]!.length as 1, v: parseInline(h[2]!) }));
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) (flush(), blocks.push({ t: 'hr' }));
    else if (li) {
      flush();
      const kind = /\d/.test(li[1]!) ? 'ol' : 'ul';
      const prev = blocks[blocks.length - 1];
      if (prev && prev.t === kind) prev.items.push(parseInline(li[2]!));
      else blocks.push({ t: kind, items: [parseInline(li[2]!)] });
    } else if (line.startsWith('>')) (flush(), blocks.push({ t: 'quote', v: parseInline(line.replace(/^>\s?/, '')) }));
    else para.push(line.trim());
  }
  flush();
  return blocks;
}

/**
 * The plain text of a passage of Markdown, as Write matches a note's quote against: the marks (headings, quotes, list bullets, emphasis, code,
 * link addresses) gone, one line, and not longer than a note can hold. Text the reader selected in the formatted view is already plain.
 */
export function plainQuote(md: string, max = 200): string {
  const line = md.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).find((l) => l && !/^([-*_])(\s*\1){2,}$/.test(l)) ?? '';
  return line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s?/, '')
    .replace(/^([-*+]|\d+[.)])\s+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}
