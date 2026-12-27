import { Field as UiField, Message } from '@cadrel/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FIGURES, BOX_BORDERS, HEADING_CASES, HEADING_ALIGNS, HEADING_DESIGNS, LEAD_INS, ORNAMENTS, type BoxBorder } from '../shared/export/design';
import { designSample, headingGallery, type SampleKind } from '../shared/export/designSample';
import { HEADING_STYLES } from '../shared/export/model';
import type { BookDetails } from '../shared/export/model';
import type { EpubPreview } from '../shared/export/preview';
import { FontSelect } from './FontSelect';
import { More } from './exportForms';
import { Field, NumberField, Select, Toggle } from './formParts';
import { FRAME_CSS, useEpubFonts } from './previewFrame';
import { refreshFontLibrary, useFontLibrary } from './fontLibraryClient';
import type { FontUploadResult } from '../shared/api';

const CASE_LABEL: Record<string, string> = { asWritten: 'As written', upper: 'ALL CAPITALS', smallCaps: 'Small capitals' };
const ALIGN_LABEL: Record<string, string> = { center: 'Centred', left: 'Left', right: 'Right' };
const LEADIN_LABEL: Record<string, string> = { none: 'None', words: 'First words in small capitals', line: 'First line in small capitals' };
const BORDER_LABEL: Record<BoxBorder, string> = { solid: 'Solid line', double: 'Double line', dashed: 'Dashed line', none: 'No border' };
const STYLE_LABEL: Record<string, string> = {
  verbatim: 'Exactly as I wrote them',
  numberWord: 'Number words (Chapter Twelve)',
  numeral: 'Numerals (Chapter 12)',
  roman: 'Roman numerals (Chapter XII)'
};

/** HTML drawn in a shadow root with the book's own stylesheet, so a sample is isolated from the app's styles. */
function Shadow({ css, html, fonts, label }: { css: string; html: string; fonts: string[]; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEpubFonts(fonts);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${FRAME_CSS}\n.epub-page { --page-w: 100%; width: auto; padding: 12px 16px; margin: 0; box-shadow: none; border: 1px solid #d8d3c6; }\n${css}</style><div class="epub-page short"><div class="epub-body">${html}</div></div>`;
  }, [css, html]);
  return <div ref={host} className="design-sample" role="img" aria-label={label} />;
}

/** A live sample of one part of the design, drawn by the same code that makes the ebook. */
function Sample({ details, kind, label }: { details: BookDetails; kind: SampleKind; label: string }) {
  const key = JSON.stringify([details.export.design, details.export.chapterHeading, details.export.sceneBreak, details.export.epub.font, details.export.epub.headingFont, details.export.epub.dropCaps, details.export.epub.paragraphStyle, details.export.epub.bodyAlign, details.export.epub.fontSize]);
  const s = useMemo(() => designSample(details, kind), [key, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  return s ? <Shadow css={s.css} html={s.html} fonts={s.fonts} label={label} /> : null;
}

function HeadingGallery({ details, onPick }: { details: BookDetails; onPick(id: string): void }) {
  const h = details.export.design.heading;
  const key = JSON.stringify([h, details.export.chapterHeading, details.export.epub.font, details.export.epub.headingFont]);
  const g = useMemo(() => headingGallery(details), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const host = useRef<HTMLDivElement>(null);
  useEpubFonts(g?.fonts ?? []);
  useEffect(() => {
    const el = host.current;
    if (!el || !g) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    root.innerHTML =
      `<style>${FRAME_CSS}\n${g.css}\n.cell { all: unset; display: block; box-sizing: border-box; cursor: pointer; border: 2px solid transparent; border-radius: 6px; background: #fffdf8; color: #1d1b16; padding: 8px 10px; overflow: hidden; height: 120px; }\n.cell.on { border-color: var(--accent, #6b5bd6); }\n.cell h1 { margin: 0 !important; font-size: 0.9em !important; }\n.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; }\n.name { font: 600 10px/1.2 system-ui, sans-serif; opacity: 0.7; margin-top: 4px; }</style>` +
      `<div class="grid">${g.items.map((i) => `<div><button type="button" class="cell${i.id === h.design ? ' on' : ''}" data-id="${i.id}" aria-label="${i.label}" aria-pressed="${i.id === h.design}">${i.html}</button><div class="name">${i.label}</div></div>`).join('')}</div>`;
    const click = (e: Event) => {
      const b = (e.target as Element).closest?.('[data-id]');
      if (b) onPick(b.getAttribute('data-id')!);
    };
    root.addEventListener('click', click);
    return () => root.removeEventListener('click', click);
  }, [g, h.design, onPick]);
  return <div ref={host} className="heading-gallery" />;
}

const FIGURES_LABEL = { default: 'The font’s own', oldstyle: 'Old-style (text figures)', lining: 'Lining (capital height)' } as const;
const colour = (v: string) => (/^#[0-9a-f]{6}$/i.test(v) ? v : '#cccccc');
function Colour({ label, value, onChange, path }: { label: string; value: string; onChange(v: string): void; path?: string }) {
  return (
    <UiField style={{ maxWidth: 160 }}>
      <span className="field-label">{label}</span>
      <input type="color" value={colour(value)} onChange={(e) => onChange(e.target.value)} aria-label={label} data-path={path} />
    </UiField>
  );
}

/** The font library: fonts uploaded to the Studio, checked for their embedding licence, shared with every member. */
export function FontLibraryPanel({ canManage }: { canManage: boolean }) {
  const faces = useFontLibrary();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FontUploadResult | null>(null);
  const families = useMemo(() => {
    const by = new Map<string, { family: string; faces: typeof faces; use: 'all' | 'print' }>();
    for (const f of faces) {
      const g = by.get(f.family) ?? { family: f.family, faces: [], use: 'all' as const };
      g.faces = [...g.faces, f];
      if (f.use === 'print') g.use = 'print';
      by.set(f.family, g);
    }
    return [...by.values()].sort((a, b) => a.family.localeCompare(b.family));
  }, [faces]);
  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const items = await Promise.all([...files].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      setResult(await window.cadrelWrite.addFonts(items));
      await refreshFontLibrary();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="font-library">
      <h4>Studio fonts</h4>
      <p className="muted small">Fonts you upload are checked for their embedding licence, then kept in the Studio so every member’s computer has them. They are embedded in ebooks and print PDFs and named in Word files.</p>
      {families.length === 0 ? (
        <p className="muted small">No fonts uploaded yet.</p>
      ) : (
        <ul className="font-library-list">
          {families.map((g) => (
            <li key={g.family}>
              <strong>{g.family}</strong> <span className="muted small">{g.faces.length} {g.faces.length === 1 ? 'style' : 'styles'}</span>
              {g.use === 'print' && <span className="badge" title="Its licence is preview and print only, so ebooks use a fallback font.">print only</span>}
              {canManage && (
                <button type="button" className="link-button" onClick={async () => { for (const f of g.faces) await window.cadrelWrite.removeFont(f.id); await refreshFontLibrary(); }}>
                  Remove from this computer
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage ? (
        <UiField>
          <span className="field-label">Add fonts (.ttf or .otf)</span>
          <input type="file" accept=".ttf,.otf" multiple disabled={busy} onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
        </UiField>
      ) : (
        <p className="muted small">Your role can use the Studio’s fonts but not add them.</p>
      )}
      {result?.refused.map((r) => (
        <Message tone="error" key={r.name} role="alert"><strong>{r.name}:</strong> {r.reason}</Message>
      ))}
      {result?.added.map((a) => (
        <Message tone="info" key={a.family}>
          Added “{a.family}”. {a.note}
        </Message>
      ))}
      {result && result.added.length > 0 && result.shared === null && <p className="muted small">This app has no Studio to share fonts with, so they stay on this computer.</p>}
      {result?.errors.map((e) => (
        <Message tone="error" key={e}>{e}</Message>
      ))}
    </section>
  );
}

/** The Design step: heading designs and their controls, first paragraph, scene breaks, element styles and fonts, each with a live sample. */
export function DesignControls({ details, edit, preview, onShow, canManageFonts }: { details: BookDetails; edit(fn: (d: BookDetails) => void): void; preview: EpubPreview | null; onShow(pageId: string | null): void; canManageFonts: boolean }) {
  const e = details.export;
  const dz = e.design;
  const h = dz.heading;
  const fp = dz.firstParagraph;
  const el = dz.elements;
  const show = (marker: string) => (
    <button type="button" className="link-button" onClick={() => onShow(preview?.pages.find((p) => p.kind === 'chapter' && p.html.includes(marker))?.id ?? preview?.pages.find((p) => p.kind === 'chapter')?.id ?? null)}>
      Show in the preview
    </button>
  );
  const ornOptions = [{ value: '', label: 'None' }, ...ORNAMENTS.map((o) => ({ value: o.id, label: o.label }))];
  return (
    <>
      <section className="design-block">
        <h4>Chapter headings</h4>
        <HeadingGallery details={details} onPick={(id) => edit((d) => void (d.export.design.heading.design = id))} />
        <p className="muted small">{HEADING_DESIGNS.find((x) => x.id === h.design)?.label ?? 'Classic'} {show('class="chapter')}</p>
        <div className="row3">
          <Select label="Numbering" value={e.chapterHeading} options={HEADING_STYLES.map((v) => ({ value: v, label: STYLE_LABEL[v] }))} path="export.chapterHeading" onChange={(v) => edit((d) => void (d.export.chapterHeading = v))} />
          <Field label="Word before the number" value={h.prefix} width={200} path="export.design.heading.prefix" placeholder="Chapter" onChange={(v) => edit((d) => void (d.export.design.heading.prefix = v))} hint="e.g. Level, Book, Day. Empty keeps what you wrote." />
          <Select label="Capitals" value={h.case} options={HEADING_CASES.map((v) => ({ value: v, label: CASE_LABEL[v] }))} path="export.design.heading.case" onChange={(v) => edit((d) => void (d.export.design.heading.case = v))} />
        </div>
        <div className="row3">
          <Select label="Alignment" value={h.align} options={HEADING_ALIGNS.map((v) => ({ value: v, label: ALIGN_LABEL[v] }))} path="export.design.heading.align" onChange={(v) => edit((d) => void (d.export.design.heading.align = v))} />
          <NumberField label="Size" unit="× body" min={0.8} max={3} step={0.1} value={h.size} path="export.design.heading.size" onChange={(v) => edit((d) => void (d.export.design.heading.size = v))} />
          <NumberField label="Letter spacing" unit="/1000 em" min={0} max={400} step={10} value={h.tracking} path="export.design.heading.tracking" onChange={(v) => edit((d) => void (d.export.design.heading.tracking = v))} />
        </div>
        <div className="row2">
          <NumberField label="Extra space above" unit="em" min={0} max={4} step={0.25} value={h.spaceBefore} path="export.design.heading.spaceBefore" onChange={(v) => edit((d) => void (d.export.design.heading.spaceBefore = v))} />
          <NumberField label="Extra space below" unit="em" min={0} max={4} step={0.25} value={h.spaceAfter} path="export.design.heading.spaceAfter" onChange={(v) => edit((d) => void (d.export.design.heading.spaceAfter = v))} />
        </div>
        <div className="row2">
          <Select label="Ornament" value={h.ornament} options={ornOptions} path="export.design.heading.ornament" onChange={(v) => edit((d) => void (d.export.design.heading.ornament = v))} hint="Shown by the designs that have a place for one (above, below, or beside the number)." />
          <Field label="Chapter-head picture" value={h.image} path="export.design.heading.image" placeholder="art:dragon-1" onChange={(v) => edit((d) => void (d.export.design.heading.image = v.trim()))} hint="A picture from Art, shown above every chapter heading. Leave empty for none." />
        </div>
      </section>

      <section className="design-block">
        <h4>First paragraph</h4>
        <Sample details={details} kind="first" label="Sample of a chapter opening" />
        <div className="row3">
          <Toggle label="Drop cap in the ebook" checked={e.epub.dropCaps} path="export.epub.dropCaps" onChange={(v) => edit((d) => void (d.export.epub.dropCaps = v))} />
          <Toggle label="Drop cap in print" checked={e.pdf.dropCaps} path="export.pdf.dropCaps" onChange={(v) => edit((d) => void (d.export.pdf.dropCaps = v))} />
          <NumberField label="Drop cap height" unit="lines" min={2} max={5} step={1} value={fp.dropLines} path="export.design.firstParagraph.dropLines" onChange={(v) => edit((d) => void (d.export.design.firstParagraph.dropLines = v))} />
        </div>
        <div className="row3">
          <Select label="Lead-in" value={fp.leadIn} options={LEAD_INS.map((v) => ({ value: v, label: LEADIN_LABEL[v] }))} path="export.design.firstParagraph.leadIn" onChange={(v) => edit((d) => void (d.export.design.firstParagraph.leadIn = v))} />
          {fp.leadIn === 'words' && <NumberField label="Words" min={1} max={12} step={1} value={fp.leadInWords} path="export.design.firstParagraph.leadInWords" onChange={(v) => edit((d) => void (d.export.design.firstParagraph.leadInWords = v))} />}
          <Toggle label="No first-line indent on the first paragraph" checked={fp.noIndent} path="export.design.firstParagraph.noIndent" onChange={(v) => edit((d) => void (d.export.design.firstParagraph.noIndent = v))} />
        </div>
        <More label="Drop cap style and type details">
          <div className="row3">
            <FontSelect label="Drop cap face" sameAs={{ label: 'Same as the text', family: e.epub.font }} value={fp.dropFont} path="export.design.firstParagraph.dropFont" onChange={(v) => edit((d) => void (d.export.design.firstParagraph.dropFont = v))} />
            <NumberField label="Drop cap size" unit="× normal" min={0.7} max={1.4} step={0.05} value={fp.dropSize} path="export.design.firstParagraph.dropSize" onChange={(v) => edit((d) => void (d.export.design.firstParagraph.dropSize = v))} />
            <NumberField label="Gap to the text" unit="em" min={0} max={0.5} step={0.02} value={fp.dropGap} path="export.design.firstParagraph.dropGap" onChange={(v) => edit((d) => void (d.export.design.firstParagraph.dropGap = v))} />
          </div>
          <div className="row3">
            <Select label="Drop cap colour" value={fp.dropColour ? 'custom' : 'text'} options={[{ value: 'text', label: 'Same as the text' }, { value: 'custom', label: 'A colour' }]} path="export.design.firstParagraph.dropColour" onChange={(v) => edit((d) => void (d.export.design.firstParagraph.dropColour = v === 'custom' ? '#7a1f1f' : ''))} />
            {fp.dropColour && <Colour label="Colour" value={fp.dropColour} onChange={(v) => edit((d) => void (d.export.design.firstParagraph.dropColour = v))} />}
            <Toggle label="Bold drop cap" checked={fp.dropBold} path="export.design.firstParagraph.dropBold" onChange={(v) => edit((d) => void (d.export.design.firstParagraph.dropBold = v))} />
          </div>
          <div className="row3">
            <Select label="Figures" value={dz.type.figures} options={FIGURES.map((v) => ({ value: v, label: FIGURES_LABEL[v] }))} path="export.design.type.figures" onChange={(v) => edit((d) => void (d.export.design.type.figures = v))} hint="Where the font has them." />
            <Toggle label="Ligatures (fi, fl)" checked={dz.type.ligatures} path="export.design.type.ligatures" onChange={(v) => edit((d) => void (d.export.design.type.ligatures = v))} />
            <Toggle label="Kerning" checked={dz.type.kerning} path="export.design.type.kerning" onChange={(v) => edit((d) => void (d.export.design.type.kerning = v))} />
          </div>
        </More>
        {show('class="first opener')}
      </section>

      <section className="design-block">
        <h4>Scene breaks</h4>
        <Sample details={details} kind="scene" label="Sample of a scene break" />
        <div className="row2">
          <Select label="Ornament" value={dz.sceneOrnament} options={ornOptions} path="export.design.sceneOrnament" onChange={(v) => edit((d) => void (d.export.design.sceneOrnament = v))} hint="Replaces the symbol below in the ebook and print; Word uses the ornament’s plain character." />
          <Field label="Symbol (when there is no ornament)" value={e.sceneBreak} width={220} path="export.sceneBreak" onChange={(v) => edit((d) => void (d.export.sceneBreak = v))} hint="Shown centred where your file has * * * or ---" />
        </div>
        {show('scenebreak')}
      </section>

      <section className="design-block">
        <h4>Boxes, messages and letters</h4>
        <Sample details={details} kind="elements" label="Sample of the book’s elements" />
        <div className="row3">
          <Select label="Stat sheet border" value={el.stats.border} options={BOX_BORDERS.map((v) => ({ value: v, label: BORDER_LABEL[v] }))} path="export.design.elements.stats.border" onChange={(v) => edit((d) => void (d.export.design.elements.stats.border = v))} />
          <Colour label="Stat sheet title bar" value={el.stats.fill} path="export.design.elements.stats.fill" onChange={(v) => edit((d) => void (d.export.design.elements.stats.fill = v))} />
          <Toggle label="Title bar" checked={el.stats.titleBar} path="export.design.elements.stats.titleBar" onChange={(v) => edit((d) => void (d.export.design.elements.stats.titleBar = v))} />
        </div>
        <div className="row3">
          <Select label="System box border" value={el.system.border} options={BOX_BORDERS.map((v) => ({ value: v, label: BORDER_LABEL[v] }))} path="export.design.elements.system.border" onChange={(v) => edit((d) => void (d.export.design.elements.system.border = v))} />
          <Colour label="System box fill" value={el.system.fill} path="export.design.elements.system.fill" onChange={(v) => edit((d) => void (d.export.design.elements.system.fill = v))} />
        </div>
        <div className="row3">
          <Select label="Notice border" value={el.notice.border} options={BOX_BORDERS.map((v) => ({ value: v, label: BORDER_LABEL[v] }))} path="export.design.elements.notice.border" onChange={(v) => edit((d) => void (d.export.design.elements.notice.border = v))} />
          <Colour label="Notice fill" value={el.notice.fill} path="export.design.elements.notice.fill" onChange={(v) => edit((d) => void (d.export.design.elements.notice.fill = v))} />
        </div>
        <div className="row3">
          {([['stats', 'stat sheets'], ['system', 'system messages'], ['notice', 'notifications'], ['texts', 'text messages'], ['letter', 'letters'], ['handwritten', 'handwritten notes']] as const).map(([k, name]) => (
            <Field key={k} label={`Usual title of ${name}`} placeholder="None" value={el.titles?.[k] ?? ''} onChange={(v) => edit((d) => void (d.export.design.elements.titles = { ...d.export.design.elements.titles, [k]: v }))} />
          ))}
        </div>
        <div className="row3">
          <Colour label="Message bubble (left)" value={el.texts.left} path="export.design.elements.texts.left" onChange={(v) => edit((d) => void (d.export.design.elements.texts.left = v))} />
          <Colour label="Message bubble (right)" value={el.texts.right} path="export.design.elements.texts.right" onChange={(v) => edit((d) => void (d.export.design.elements.texts.right = v))} />
          <NumberField label="Verse indent step" unit="/10 em" min={0} max={40} step={1} value={el.verseIndent} path="export.design.elements.verseIndent" onChange={(v) => edit((d) => void (d.export.design.elements.verseIndent = v))} />
        </div>
        <Toggle label="Black-and-white safe: print the fills in greys" checked={el.bwSafe} path="export.design.elements.bwSafe" onChange={(v) => edit((d) => void (d.export.design.elements.bwSafe = v))} />
        <More label="Fonts for these">
          <FontSelect label="System boxes and stat sheets" kinds={['mono']} sameAs={{ label: 'The usual monospace', family: 'monospace' }} value={el.systemFont} path="export.design.elements.systemFont" onChange={(v) => edit((d) => void (d.export.design.elements.systemFont = v))} />
          <FontSelect label="Text messages" kinds={['sans']} sameAs={{ label: 'The usual sans-serif', family: 'sans-serif' }} value={el.textFont} path="export.design.elements.textFont" onChange={(v) => edit((d) => void (d.export.design.elements.textFont = v))} />
          <FontSelect label="Letters" sameAs={{ label: 'Same as the book', family: e.epub.font }} value={el.letterFont} path="export.design.elements.letterFont" onChange={(v) => edit((d) => void (d.export.design.elements.letterFont = v))} />
          <FontSelect label="Handwritten notes" kinds={['hand']} sameAs={{ label: 'The usual cursive', family: 'cursive' }} value={el.handwrittenFont} path="export.design.elements.handwrittenFont" onChange={(v) => edit((d) => void (d.export.design.elements.handwrittenFont = v))} />
        </More>
        {show('class="box')}
      </section>

      <FontLibraryPanel canManage={canManageFonts} />
    </>
  );
}
