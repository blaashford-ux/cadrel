import { strToU8, zipSync } from 'fflate';

/**
 * A deliberately messy Word file, built by hand (TYPESETTING-SPEC-PLAN.md, T4): misused styles, typed chapter heads and scene breaks,
 * blank-line gaps, a contents line, a drawn rule, a footnote, a text box, a picture, an equation, a list, a table and tracked changes.
 * Every word in it can be counted, so a test can prove an import lost none.
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const t = (s: string) => `<w:t xml:space="preserve">${esc(s)}</w:t>`;
const run = (s: string, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}${t(s)}</w:r>`;
const para = (inner: string, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
const text = (s: string, ppr = '', rpr = '') => para(run(s, rpr), ppr);
const empty = () => '<w:p/>';

const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);

export const MESSY_WORDS_NOTE = 'counted from the XML, not from the importer';

export function messyDocx(): Uint8Array {
  const NS =
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" ' +
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
  const bigCentered = '<w:jc w:val="center"/>';
  const bigBold = '<w:b/><w:sz w:val="36"/>';
  const picture =
    `<w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture 1" descr="A map of the old river"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  const textBox =
    `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent>${text('Margin note from the box')}</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice>` +
    `<mc:Fallback><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml"><v:textbox><w:txbxContent>${text('Margin note from the box')}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
  const body = [
    text('A Messy Book', '<w:pStyle w:val="Title"/>'),
    // a typed chapter head: pattern, centered, bold, large, after a page break
    text('Chapter 1', `<w:pageBreakBefore/>${bigCentered}`, bigBold),
    para(run('The rain came in off the river and kept coming. ') + run('It did not stop for the market.', '<w:i/>') + `<w:r><w:footnoteReference w:id="2"/></w:r>`),
    text('A second paragraph, with a drawn rule after it.'),
    '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>',
    text('After the rule the road went on.'),
    text('***', bigCentered),
    text('Typed break above, and a second typed form below.'),
    text('* * *'),
    text('He walked until dark.'),
    empty(), empty(), empty(),
    text('Three blank paragraphs came before this one, which might be a break.'),
    // a real heading, and a heading style on a whole paragraph
    text('Chapter 2: The River', '<w:pStyle w:val="Heading1"/>'),
    text(
      'This whole paragraph was given the Heading 1 style by mistake, so it is long enough that nobody could mean it as a chapter title at all, and it should be offered back as ordinary text.',
      '<w:pStyle w:val="Heading1"/>'
    ),
    // a plain "Chapter 3" with nothing to back it up, a bare number, and a title-like line
    text('Chapter 3'),
    text('Some words under chapter three.'),
    text('12'),
    text('More words under the number.'),
    para(run('Chapter 4') + '<w:r><w:tab/></w:r>' + run('55')),
    text('The Aftermath', `<w:pageBreakBefore/>${bigCentered}`, '<w:b/>'),
    para(picture),
    para(run('A line with a text box') + textBox),
    para(
      run('Equation: ') +
        '<m:oMath><m:r><m:t>x squared</m:t></m:r></m:oMath>'
    ),
    para(run('Kept ') + '<w:ins w:id="1" w:author="a"><w:r>' + t('inserted words ') + '</w:r></w:ins>' + '<w:del w:id="2" w:author="a"><w:r><w:delText>deleted words that must not count</w:delText></w:r></w:del>' + run('and the rest.')),
    text('# not a heading, just a hash', ''),
    text('First list item', '<w:pStyle w:val="ListBullet"/>'),
    text('Second list item', '<w:pStyle w:val="ListBullet"/>'),
    '<w:tbl><w:tr><w:tc>' + text('Cell A') + '</w:tc><w:tc>' + text('Cell B') + '</w:tc></w:tr></w:tbl>',
    text('The end of the book, with a link.')
  ].join('');
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`;
  const styles =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>` +
    '<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:sz w:val="52"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/></w:style></w:styles>';
  const footnotes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes ${NS}>` +
    '<w:footnote w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
    `<w:footnote w:id="2">${text('A footnote about the market.')}</w:footnote></w:footnotes>`;
  const rels =
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>';
  const footer = `<?xml version="1.0"?><w:ftr ${NS}>${text('Running footer text')}</w:ftr>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'word/document.xml': strToU8(doc),
    'word/styles.xml': strToU8(styles),
    'word/footnotes.xml': strToU8(footnotes),
    'word/footer1.xml': strToU8(footer),
    'word/_rels/document.xml.rels': strToU8(rels),
    'word/media/image1.png': PNG
  });
}
