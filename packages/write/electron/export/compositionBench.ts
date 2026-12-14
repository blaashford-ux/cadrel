/**
 * Test harness (not part of the app): the composition benchmark of the typesetting plan (T0).
 *   electron compositionBench.js <out.json> <repoRoot>
 * Lays the same paragraphs out in Chromium (the print engine's line breaker) with and without hyphenation and with
 * `text-wrap: pretty`, breaks them again with a reference Knuth-Plass breaker, and scores every set of lines the same way.
 */
import { app, BrowserWindow } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { hyphenateHtml } from '../../src/shared/export/hyphenate';
import { gutterForPages } from '../../src/shared/export/trim';
import { paragraph, rng } from '../../src/shared/export/testing/prose';
import { breakParagraph, SHY } from '../../src/shared/export/typeset/knuthPlass';
import { lineMetrics, type QualityLine } from '../../src/shared/export/typeset/lineQuality';

app.disableHardwareAcceleration();
app.on('window-all-closed', () => undefined);

const PX = 96;
const FONT_PT = 11;
const INDENT_IN = 0.25;

/** Runs in the page. Each word piece (between spaces and soft hyphens) sits in its own span, which can never be split across lines, so its top says which line it is on. */
const EXTRACT = `(() => {
  const SHY = '\\u00AD';
  return [...document.querySelectorAll('p')].map((p) => {
    const lines = [];
    let cur = '', top = null, delim = '';
    for (const n of p.childNodes) {
      if (n.nodeType === 3) { delim = n.data === SHY ? 'shy' : n.data === ' ' ? 'space' : delim; if (delim === 'space') cur += ' '; continue; }
      const t = n.getBoundingClientRect().top;
      if (top !== null && t > top + 3) {
        const hy = delim === 'shy';
        lines.push({ text: hy ? cur.trim() + '-' : cur.trim(), hyphenated: hy });
        cur = '';
      }
      top = t;
      cur += n.textContent;
      delim = '';
    }
    lines.push({ text: cur.trim(), hyphenated: false });
    return lines;
  });
})()`;

const MEASURE_SCRIPT = `((strings) => {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;white-space:pre;hyphens:none;text-wrap:nowrap;';
  document.body.appendChild(host);
  const spans = strings.map((s) => { const e = document.createElement('span'); e.textContent = s; host.appendChild(e); return e; });
  const out = spans.map((e) => e.getBoundingClientRect().width);
  host.remove();
  return out;
})`;

/** A paragraph as HTML with every word piece in a span (see EXTRACT). */
const spans = (t: string) => t.split(/(\u00AD| )/).map((x) => (x === '\u00AD' || x === ' ' || x === '' ? x : `<span>${x.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`)).join('');

interface Config {
  name: string;
  measureIn: number;
}

app.whenReady().then(async () => {
  const [out, root] = process.argv.slice(-2) as [string, string];
  try {
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false, offscreen: true } });
    const fontDir = path.join(root, 'assets', 'fonts', 'eb-garamond');
    const tmp = await fs.mkdtemp(path.join((await import('node:os')).tmpdir(), 'cadrel-bench-'));
    const page = path.join(tmp, 'page.html');
    await fs.writeFile(page, `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><style>
@font-face { font-family: "EB Garamond"; src: url("file://${fontDir}/Regular.ttf"); font-weight: 400; }
body { margin: 0; font: ${FONT_PT}pt "EB Garamond"; line-height: 1.25; }
p { margin: 0 0 6px; text-align: justify; text-indent: ${INDENT_IN}in; }
body.hy p { hyphens: manual; } body.nohy p { hyphens: none; }
body.pretty p { text-wrap: pretty; } body.plain p { text-wrap: wrap; }
body.ws3 p { word-spacing: -0.03em; } body.ws5 p { word-spacing: -0.05em; }
</style></head><body></body></html>`);
    await win.loadFile(page);
    await win.webContents.executeJavaScript('document.fonts.load("11pt \\"EB Garamond\\"").then(() => document.fonts.ready)');
    const run = <T>(js: string) => win.webContents.executeJavaScript(js) as Promise<T>;
    const supportsPretty = await run<boolean>(`CSS.supports('text-wrap', 'pretty')`);
    const chromium = process.versions.chrome;

    // the corpus: synthetic fiction-like paragraphs, 3 to 8 sentences each
    const r = rng(2031);
    // CADREL_BENCH_TEXT=/path/to/chapter.md reads real paragraphs instead (plain text or Markdown; blank-line separated; headings and fences skipped)
    const real = process.env.CADREL_BENCH_TEXT
      ? (await import('node:fs')).readFileSync(process.env.CADREL_BENCH_TEXT, 'utf8').split(/\n\s*\n/).map((x) => x.replace(/\s+/g, ' ').replace(/[*_]/g, '').trim()).filter((x) => x.length > 80 && !/^(#|:::|```|>|-|\d+\.)/.test(x))
      : null;
    const plain = real && real.length ? real : Array.from({ length: 150 }, () => paragraph(r, 3 + Math.floor(r() * 6)));
    const hyphenated = plain.map((p) => hyphenateHtml(p, 'en-us'));

    const configs: Config[] = [
      { name: 'trim 5.5x8.5 (measure from the default margins)', measureIn: 5.5 - 0.5 - gutterForPages(300) },
      { name: 'narrow 4.25 x 6.87 mass market', measureIn: 4.25 - 0.4 - 0.55 }
    ];

    // widths of every piece the reference breaker needs
    const pieces = new Set<string>([' ', '-']);
    for (const h of hyphenated) for (const w of h.split(' ')) { for (const part of w.split(SHY)) pieces.add(part); pieces.add(w.split(SHY).join('')); }
    const cache = new Map<string, number>();
    const measureInto = async (strings: string[]) => {
      const need = [...new Set(strings)].filter((s) => !cache.has(s));
      const CH = 4000;
      for (let i = 0; i < need.length; i += CH) {
        const chunk = need.slice(i, i + CH);
        const widths = await run<number[]>(`${MEASURE_SCRIPT}(${JSON.stringify(chunk)})`);
        chunk.forEach((s, k) => cache.set(s, widths[k]!));
      }
    };
    await measureInto([...pieces]);
    const width = (s: string) => cache.get(s) ?? NaN;

    const results: Record<string, unknown> = { chromium, supportsPretty, fontPt: FONT_PT, indentIn: INDENT_IN, paragraphs: plain.length, words: plain.join(' ').split(' ').length, configs: [] as unknown[] };
    for (const cfg of configs) {
      const measure = cfg.measureIn * PX;
      const indent = INDENT_IN * PX;
      const variants: Record<string, { lines: QualityLine[][]; ms?: number }> = {};
      const chromeRun = async (name: string, hy: boolean, pretty: boolean, ws = '') => {
        const src = hy ? hyphenated : plain;
        await run(`document.body.className = '${hy ? 'hy' : 'nohy'} ${pretty ? 'pretty' : 'plain'} ${ws}'; document.body.style.width = '${measure}px'; document.body.innerHTML = ${JSON.stringify(src.map((t) => `<p>${spans(t)}</p>`).join(''))}; document.body.getBoundingClientRect().height;`);
        const t0 = Date.now();
        await run('document.body.getBoundingClientRect().height');
        const lines = await run<QualityLine[][]>(EXTRACT);
        variants[name] = { lines, ms: Date.now() - t0 };
      };
      await chromeRun('chromium, no hyphenation (the app default)', false, false);
      await chromeRun('chromium, hyphenation', true, false);
      await chromeRun('chromium text-wrap: pretty, no hyphenation', false, true);
      await chromeRun('chromium text-wrap: pretty, hyphenation', true, true);
      await chromeRun('chromium, hyphenation, word-spacing -0.03em', true, false, 'ws3');
      await chromeRun('chromium, hyphenation, word-spacing -0.05em', true, false, 'ws5');
      const kp = (shrink: number, noHyphens: boolean) =>
        hyphenated.map((h) => breakParagraph(h.split(' '), { measure, indent, width, shrink, stretch: 0.5, noHyphens }).map((l) => ({ text: l.text, hyphenated: l.hyphenated })));
      variants['Knuth-Plass, no hyphenation, spaces never shrink'] = { lines: kp(0, true) };
      variants['Knuth-Plass, hyphenation, spaces never shrink'] = { lines: kp(0, false) };
      variants['Knuth-Plass, hyphenation, spaces may shrink (TeX)'] = { lines: kp(1 / 3, false) };
      // measure every line once, so the scoring is synchronous
      await measureInto(Object.values(variants).flatMap((v) => v.lines.flat().map((l) => l.text)));
      const table: Record<string, unknown> = {};
      for (const [name, v] of Object.entries(variants)) table[name] = { ...lineMetrics(v.lines, { measure, indent, width }), ...(v.ms !== undefined ? { layoutMs: v.ms } : {}) };
      (results.configs as unknown[]).push({ name: cfg.name, measurePx: Math.round(measure * 10) / 10, measureIn: Math.round(cfg.measureIn * 100) / 100, variants: table });
    }
    await fs.writeFile(out, JSON.stringify(results, null, 2));
    await fs.rm(tmp, { recursive: true, force: true });
    app.exit(0);
  } catch (e) {
    console.error(e);
    await fs.writeFile(out + '.err', String((e as Error)?.stack ?? e)).catch(() => undefined);
    app.exit(1);
  }
});
