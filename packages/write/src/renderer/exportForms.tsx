import type { BodyAlign, BookDetails, ParagraphStyle } from '../shared/export/model';
import { OUTPUT_LABELS, type OutputKind } from '../shared/export/outputs';
import { PAPERBACK_TRIMS, trimsFor, type Binding } from '../shared/export/trim';
import { FontSelect } from './FontSelect';
import { Field, NumberField, Select, TextArea, Toggle } from './formParts';

export const PSTYLE: { value: ParagraphStyle; label: string }[] = [
  { value: 'blockGap', label: 'Blank line between paragraphs' },
  { value: 'blockNoGap', label: 'No gap between paragraphs' },
  { value: 'indent', label: 'First-line indent' }
];
export const BODY_ALIGN: { value: BodyAlign; label: string }[] = [
  { value: 'justify', label: 'Justified (flush both sides)' },
  { value: 'left', label: 'Left (ragged right)' }
];
export const TRIM_OPTIONS = PAPERBACK_TRIMS.map((t) => ({ value: t.key, label: `${t.label}${t.key === '5.5x8.5' ? ' (default)' : ''}` }));
export const KINDS: OutputKind[] = ['epub', 'pdf', 'docx'];

/** The rest of a step's settings, folded away: a profile sets them, so most Books never open this. */
export function More({ children, label = 'More' }: { children: React.ReactNode; label?: string }) {
  return (
    <details className="more">
      <summary>{label}</summary>
      {children}
    </details>
  );
}

export interface ExportFormProps {
  details: BookDetails;
  edit(fn: (d: BookDetails) => void): void;
  /** Editing the defaults for new books: no cover image (that belongs to one book). */
  template?: boolean;
}

export interface OutputsFormProps extends ExportFormProps {
  /** Only these outputs (Format splits the ebook from print and Word). */
  only?: OutputKind[];
  /** The section's heading (default "Outputs"). */
  heading?: string;
  /** The cover is chosen elsewhere on the page. */
  noCover?: boolean;
  /** No on/off box per output: the Book's editions decide which are made (Format). */
  noToggle?: boolean;
  /** The font pickers are shown elsewhere on the page (Format has them at the top of Design). */
  noFonts?: boolean;
}

type FontKind = 'epub' | 'pdf';
const FONT_HINT: Record<FontKind, string> = {
  epub: 'The included fonts are embedded in the ebook (with their licences) so every reader shows them. A font installed on your computer is only named — e-readers use it only if they have it.',
  pdf: 'Any font is embedded in the PDF. Check that your licence allows commercial printing.'
};

function BodyFont({ details, edit, kind, label = 'Body font' }: ExportFormProps & { kind: FontKind; label?: string }) {
  return <FontSelect label={label} role="body" value={details.export[kind].font} path={`export.${kind}.font`} onChange={(v) => edit((d) => void (d.export[kind].font = v))} hint={FONT_HINT[kind]} />;
}

function HeadingFont({ details, edit, kind, label = 'Chapter heading font' }: ExportFormProps & { kind: FontKind; label?: string }) {
  const e = details.export[kind];
  return (
    <FontSelect
      label={label}
      role="heading"
      sameAs={{ label: 'Same as body font', family: e.font }}
      value={e.headingFont}
      path={`export.${kind}.headingFont`}
      onChange={(v) => edit((d) => void (d.export[kind].headingFont = v))}
      hint="Used for chapter headings, sub-headings and the title page."
    />
  );
}

/** Heading and body fonts for the ebook and for print, together. */
export function FontControls({ details, edit }: ExportFormProps) {
  return (
    <section className="design-block">
      <h4>Fonts</h4>
      {(['epub', 'pdf'] as const).map((kind) => {
        const name = kind === 'epub' ? 'Ebook' : 'Print';
        return (
          <div key={kind} className="row2">
            <HeadingFont details={details} edit={edit} kind={kind} label={`${name} heading font`} />
            <BodyFont details={details} edit={edit} kind={kind} label={`${name} body font`} />
          </div>
        );
      })}
    </section>
  );
}

/** The output checkboxes, each with its own variables. */
export function OutputsForm({ details, edit, template, only, heading, noCover, noToggle, noFonts }: OutputsFormProps) {
  const e = details.export;
  const toggleOutput = (k: OutputKind, on: boolean) => edit((d) => void (d.export.outputs[k] = on));
  return (
            <section>
              <h4>{heading ?? 'Outputs'}</h4>
              {KINDS.filter((k) => !only || only.includes(k)).map((k) => (
                <div key={k} className="output-block">
                  {!noToggle && <Toggle label={OUTPUT_LABELS[k]} path={`export.outputs.${k}`} checked={e.outputs[k]} onChange={(v) => toggleOutput(k, v)} />}
                  {e.outputs[k] && k === 'epub' && (
                    <div className="output-panel">
                      <div className="row2">
                        <Field label="Language code" value={e.epub.language} width={160} path="export.epub.language" onChange={(v) => edit((d) => void (d.export.epub.language = v))} hint="e.g. en, en-GB, fr" />
                        <Select label="Paragraphs" value={e.epub.paragraphStyle} options={PSTYLE} path="export.epub.paragraphStyle" onChange={(v) => edit((d) => void (d.export.epub.paragraphStyle = v))} />
                      </div>
                      {!noFonts && <BodyFont details={details} edit={edit} kind="epub" />}
                      <div className="row2">
                        <Toggle label="Drop cap on the first paragraph of each chapter" checked={e.epub.dropCaps} path="export.epub.dropCaps" onChange={(v) => edit((d) => void (d.export.epub.dropCaps = v))} />
                      </div>
                      <More>
                      <Select label="Text alignment" value={e.epub.bodyAlign} options={BODY_ALIGN} path="export.epub.bodyAlign" onChange={(v) => edit((d) => void (d.export.epub.bodyAlign = v))} hint="Applies to body paragraphs. Use a ::: center fence in the text to align a part differently." />
                      {!noFonts && <HeadingFont details={details} edit={edit} kind="epub" />}
                      <TextArea label="Description" rows={3} value={e.epub.description} path="export.epub.description" onChange={(v) => edit((d) => void (d.export.epub.description = v))} hint="Stored in the ebook’s metadata (KDP uses its own listing form for the store description)." />
                      <div className="row2">
                        <Field label="Publisher" value={details.copyright.publisher} path="copyright.publisher" onChange={(v) => edit((d) => void (d.copyright.publisher = v))} hint="Also printed on the copyright page." />
                        <Field label="ISBN" value={details.copyright.isbn} path="copyright.isbn" onChange={(v) => edit((d) => void (d.copyright.isbn = v))} hint="Also printed on the copyright page." />
                      </div>
                      <div className="row2">
                        <NumberField label="Font size" unit="pt" min={8} max={20} step={0.5} value={e.epub.fontSize} path="export.epub.fontSize" onChange={(v) => edit((d) => void (d.export.epub.fontSize = v))} />
                      </div>
                      </More>
                      {!template && !noCover && (
                      <div className="field">
                        <span className="field-label">Cover image (optional, JPEG or PNG; the EPUB gets a JPEG)</span>
                        <div className="inline">
                          <button
                            type="button"
                            onClick={async () => {
                              const p = await window.cadrelWrite.pickCoverImage();
                              if (p) edit((d) => void (d.export.epub.coverImage = p));
                            }}
                          >
                            Choose image…
                          </button>
                          {e.epub.coverImage ? (
                            <>
                              <code className="path">{e.epub.coverImage}</code>
                              <button type="button" onClick={() => edit((d) => void (d.export.epub.coverImage = ''))}>
                                Remove
                              </button>
                            </>
                          ) : (
                            <span className="muted">None (KDP takes the cover as a separate upload)</span>
                          )}
                        </div>
                      </div>
                      )}
                    </div>
                  )}
                  {e.outputs[k] && k === 'pdf' && (
                    <div className="output-panel">
                      <div className="row2">
                        <Select label="Trim size" value={e.pdf.trim} options={TRIM_OPTIONS} path="export.pdf.trim" onChange={(v) => edit((d) => void (d.export.pdf.trim = v))} hint="KDP paperback sizes, from 5 × 8 in." />
                        <Select label="Paragraphs" value={e.pdf.paragraphStyle} options={PSTYLE} path="export.pdf.paragraphStyle" onChange={(v) => edit((d) => void (d.export.pdf.paragraphStyle = v))} />
                      </div>
                      {!noFonts && <BodyFont details={details} edit={edit} kind="pdf" />}
                      <More>
                      <Select label="Text alignment" value={e.pdf.bodyAlign} options={BODY_ALIGN} path="export.pdf.bodyAlign" onChange={(v) => edit((d) => void (d.export.pdf.bodyAlign = v))} hint="Applies to body paragraphs. Use a ::: center fence in the text to align a part differently." />
                      {!noFonts && <HeadingFont details={details} edit={edit} kind="pdf" />}
                      <div className="row3">
                        <Select
                          label="Inside (gutter) margin"
                          value={e.pdf.gutter === 'auto' ? 'auto' : 'manual'}
                          options={[{ value: 'auto', label: 'Automatic (KDP table)' }, { value: 'manual', label: 'Set manually' }]}
                          path="export.pdf.gutter" onChange={(v) => edit((d) => void (d.export.pdf.gutter = v === 'auto' ? 'auto' : 0.7))}
                        />
                        {e.pdf.gutter === 'auto' ? (
                          <NumberField label="Extra inside margin" unit="in" min={0} max={0.5} step={0.0125} value={e.pdf.gutterExtra} path="export.pdf.gutterExtra" onChange={(v) => edit((d) => void (d.export.pdf.gutterExtra = v))} hint="Added to KDP’s minimum, so no letter crosses it. Raise it if KDP says text is outside the margins." />
                        ) : (
                          <NumberField label="Gutter" unit="in" min={0.25} max={2} value={e.pdf.gutter} path="export.pdf.gutter" onChange={(v) => edit((d) => void (d.export.pdf.gutter = v))} hint="KDP’s minimum is 0.375–0.875 by page count. Stay at least 0.02 above it." />
                        )}
                        <NumberField label="Outside margin" unit="in" min={0.25} max={2} value={e.pdf.outerMargin} path="export.pdf.outerMargin" onChange={(v) => edit((d) => void (d.export.pdf.outerMargin = v))} />
                      </div>
                      <div className="row3">
                        <NumberField label="Top margin" unit="in" min={0.25} max={2} value={e.pdf.topMargin} path="export.pdf.topMargin" onChange={(v) => edit((d) => void (d.export.pdf.topMargin = v))} />
                        <NumberField label="Bottom margin" unit="in" min={0.25} max={2} value={e.pdf.bottomMargin} path="export.pdf.bottomMargin" onChange={(v) => edit((d) => void (d.export.pdf.bottomMargin = v))} />
                        <NumberField label="Font size" unit="pt" min={8} max={16} step={0.5} value={e.pdf.fontSize} path="export.pdf.fontSize" onChange={(v) => edit((d) => void (d.export.pdf.fontSize = v))} />
                      </div>
                      <div className="row3">
                        <NumberField label="Chapter drop" unit="in" min={0} max={3} step={0.05} value={e.pdf.chapterSink} path="export.pdf.chapterSink" onChange={(v) => edit((d) => void (d.export.pdf.chapterSink = v))} hint="Space above each chapter heading, below the top margin. 0 starts at the margin." />
                      </div>
                      <div className="row2">
                        <Select
                          label="Running head"
                          value={e.pdf.runningHead}
                          options={[
                            { value: 'none', label: 'None' },
                            { value: 'author', label: 'Author name on every page' },
                            { value: 'title', label: 'Book title on every page' },
                            { value: 'authorTitle', label: 'Author on left pages, title on right' },
                            { value: 'chapter', label: 'Chapter title on every page' },
                            { value: 'authorChapter', label: 'Author on left pages, chapter title on right' },
                            { value: 'titleChapter', label: 'Book title on left pages, chapter title on right' }
                          ]}
                          path="export.pdf.runningHead" onChange={(v) => edit((d) => void (d.export.pdf.runningHead = v))}
                        />
                        <div>
                          <Toggle label="Chapters start on a right-hand page" checked={e.pdf.rectoStarts} path="export.pdf.rectoStarts" onChange={(v) => edit((d) => void (d.export.pdf.rectoStarts = v))} />
                          <Toggle label="Page numbers" checked={e.pdf.pageNumbers} path="export.pdf.pageNumbers" onChange={(v) => edit((d) => void (d.export.pdf.pageNumbers = v))} />
                        </div>
                      </div>
                      <div className="row3">
                        <Select
                          label="Page numbers in the front matter"
                          value={e.pdf.frontNumbers}
                          options={[{ value: 'none', label: 'None' }, { value: 'roman', label: 'Roman numerals on the Contents page' }]}
                          path="export.pdf.frontNumbers" onChange={(v) => edit((d) => void (d.export.pdf.frontNumbers = v === 'roman' ? 'roman' : 'none'))}
                          hint="Counted from the first page of the book (the Contents on page 5 is numbered v)."
                        />
                        <NumberField label="First chapter’s page number" min={1} max={999} step={1} value={e.pdf.startPage} path="export.pdf.startPage" onChange={(v) => edit((d) => void (d.export.pdf.startPage = Math.max(1, Math.round(v))))} hint="Usually 1." />
                        <div>
                          <Toggle label="Page number on a chapter’s first page" checked={e.pdf.openerFolios} path="export.pdf.openerFolios" onChange={(v) => edit((d) => void (d.export.pdf.openerFolios = v))} />
                        </div>
                      </div>
                      <div className="row2">
                        <Select
                          label="Space between words"
                          value={e.pdf.wordSpacing === 0 ? 'normal' : e.pdf.wordSpacing <= -0.045 ? 'tight' : e.pdf.wordSpacing < 0 ? 'slight' : 'loose'}
                          options={[{ value: 'normal', label: 'Normal' }, { value: 'slight', label: 'Slightly tighter (even lines)' }, { value: 'tight', label: 'Tighter (evener lines, closer words)' }, { value: 'loose', label: 'Wider' }]}
                          path="export.pdf.wordSpacing" onChange={(v) => edit((d) => void (d.export.pdf.wordSpacing = v === 'normal' ? 0 : v === 'slight' ? -0.03 : v === 'tight' ? -0.05 : 0.03))}
                          hint="Justified lines look more even with slightly tighter spaces. Pairs well with hyphenation."
                        />
                        <div>
                          <Toggle label="Avoid a one-word last line" checked={e.pdf.balanceLastLines} path="export.pdf.balanceLastLines" onChange={(v) => edit((d) => void (d.export.pdf.balanceLastLines = v))} hint="Lets the layout rebalance the last lines of a paragraph. Can loosen a line or two." />
                        </div>
                      </div>
                      <div className="row3">
                        <div>
                          <Toggle label="Hyphenate long words" checked={e.pdf.hyphenate} path="export.pdf.hyphenate" onChange={(v) => edit((d) => void (d.export.pdf.hyphenate = v))} hint="Breaks long words at the line end, by the patterns for the book’s language (English, German, French, Spanish, Italian, Portuguese, Dutch, Swedish)." />
                        </div>
                        <NumberField label="Widow lines" min={1} max={4} step={1} value={e.pdf.widows} path="export.pdf.widows" onChange={(v) => edit((d) => void (d.export.pdf.widows = v))} hint="The fewest lines of a paragraph left at the top of a page." />
                        <NumberField label="Orphan lines" min={1} max={4} step={1} value={e.pdf.orphans} path="export.pdf.orphans" onChange={(v) => edit((d) => void (d.export.pdf.orphans = v))} hint="The fewest lines of a paragraph left at the foot of a page." />
                      </div>
                      <Select
                        label="Print footnotes as"
                        value={e.pdf.footnotes}
                        options={[
                          { value: 'page', label: 'Notes at the foot of the page' },
                          { value: 'endnotes', label: 'Endnotes at the end of each chapter' }
                        ]}
                        path="export.pdf.footnotes"
                        onChange={(v) => edit((d) => void (d.export.pdf.footnotes = v))}
                        hint="Use endnotes for a book with long or many footnotes: a note too long for its page would otherwise be cut off."
                      />
                      <Toggle label="Clickable web links in the PDF" checked={e.pdf.links} path="export.pdf.links" onChange={(v) => edit((d) => void (d.export.pdf.links = v))} hint="Leave off for KDP, which removes links as “non-printable markup”. The addresses are printed either way." />
                      </More>
                    </div>
                  )}
                  {e.outputs[k] && k === 'docx' && (
                    <div className="output-panel">
                      <div className="row3">
                        <Select label="Page size" value={e.docx.trim} options={TRIM_OPTIONS} path="export.docx.trim" onChange={(v) => edit((d) => void (d.export.docx.trim = v))} />
                        <Select label="Paragraphs" value={e.docx.paragraphStyle} options={PSTYLE} path="export.docx.paragraphStyle" onChange={(v) => edit((d) => void (d.export.docx.paragraphStyle = v))} />
                      </div>
                      <More>
                        <div className="row3">
                          <Select label="Text alignment" value={e.docx.bodyAlign} options={BODY_ALIGN} path="export.docx.bodyAlign" onChange={(v) => edit((d) => void (d.export.docx.bodyAlign = v))} hint="Applies to body paragraphs. Use a ::: center fence in the text to align a part differently." />
                          <NumberField label="Font size" unit="pt" min={8} max={20} step={0.5} value={e.docx.fontSize} path="export.docx.fontSize" onChange={(v) => edit((d) => void (d.export.docx.fontSize = v))} />
                        </div>
                      </More>
                      <p className="muted small">The contents list is linked but has no page numbers (pages can’t be measured without Word). Blank lines use non-breaking spaces so importers keep them.</p>
                    </div>
                  )}
                </div>
              ))}
            </section>
  );
}

/** Chapter-heading style, quotes and scene-break symbol. */
export function TextForm({ details, edit, quotesOnly }: ExportFormProps & { /** Only the quotes choice: the Design step has its own controls for headings and scene breaks. */ quotesOnly?: boolean }) {
  const e = details.export;
  return (
            <section>
              <h4>Text</h4>
              {!quotesOnly && <Field label="Scene-break symbol" value={e.sceneBreak} width={220} path="export.sceneBreak" onChange={(v) => edit((d) => void (d.export.sceneBreak = v))} hint="Shown centred where your file has * * * or ---" />}
              <More>
              <div className="row2">
                {!quotesOnly && <Select
                  label="Chapter headings"
                  value={e.chapterHeading}
                  options={[
                    { value: 'verbatim', label: 'Exactly as I wrote them' },
                    { value: 'numberWord', label: 'Number words (Chapter Twelve: Title)' },
                    { value: 'numeral', label: 'Numerals (Chapter 12: Title)' },
                    { value: 'roman', label: 'Roman numerals (Chapter XII: Title)' }
                  ]}
                  path="export.chapterHeading" onChange={(v) => edit((d) => void (d.export.chapterHeading = v))}
                  hint="“Chapter 12: Title” becomes “Chapter Twelve:” plus an italic title."
                />}
                <Select
                  label="Typographic (curly) quotes"
                  value={e.smartQuotes}
                  options={[
                    { value: 'auto', label: 'Automatic' },
                    { value: 'always', label: 'Always convert' },
                    { value: 'never', label: 'Never convert' }
                  ]}
                  path="export.smartQuotes" onChange={(v) => edit((d) => void (d.export.smartQuotes = v))}
                  hint="Automatic converts only if your text has straight quotes."
                />
              </div>
              </More>
            </section>
  );
}
/** The trims on offer for one binding, in the same shape. */
export const trimOptionsFor = (b: Binding) => trimsFor(b).map((t) => ({ value: t.key, label: t.label }));
