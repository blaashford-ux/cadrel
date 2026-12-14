import { describe, expect, it } from 'vitest';
import { STARTER_DESIGNS } from '../formatProfiles';
import { defaultBookDetails } from './model';
import { applyOverrides } from './layers';
import { auditEpubCss } from './epubCssAudit';
import { epubCss } from './epub';

describe('T5 css audit: the rules', () => {
  it('finds each kind of problem', () => {
    const css = `
p { font-size: 11pt !important; }
.a { position: absolute; top: 4px; }
.b { height: 300px; max-width: 5in; margin: 0 12px; }
.c { line-height: 14pt; text-indent: 0.2in; }
.d { border: 1px solid #444; margin: 1em; max-height: 95vh; height: 0; min-width: 60%; }
@page { size: 5.5in 8.5in; }
.e { string-set: chapter content(text); }
/* p { font-size: 9pt } */
`;
    const f = auditEpubCss(css);
    const by = (r: string) => f.filter((x) => x.rule === r).map((x) => x.declaration);
    expect(by('important')).toEqual(['font-size: 11pt !important']);
    expect(by('position')).toEqual(['position: absolute']);
    expect(by('fixed-size')).toEqual(['height: 300px', 'max-width: 5in']);
    expect(by('absolute-type')).toEqual(['font-size: 11pt !important', 'line-height: 14pt']);
    expect(by('absolute-spacing')).toEqual(['top: 4px', 'margin: 0 12px', 'text-indent: 0.2in']);
    expect(by('print-leak').length).toBeGreaterThanOrEqual(3); // @page, 5in, 0.2in, string-set, size
    expect(f.some((x) => x.selector === '.d')).toBe(false); // a 1px border, em margin, vh and % sizes are fine
  });
  it('holds a Kindle build to more', () => {
    const css = '.x { display: flex; } .y { background: url(a.png); } .z { max-height: 95vh; }';
    expect(auditEpubCss(css).filter((x) => x.rule === 'kindle-unsafe')).toEqual([]);
    expect(auditEpubCss(css, { kindle: true }).map((x) => x.declaration)).toEqual(['display: flex', 'background: url(a.png)', 'max-height: 95vh']);
  });
});

describe('T5 css audit: every stylesheet the app writes', () => {
  const base = defaultBookDetails({ title: 'T', author: 'A', year: 2031 });
  const designs = [['default', base.export.design] as const, ...STARTER_DESIGNS.map((s) => [s.name, applyOverrides(base, s.overrides).export.design] as const)];
  for (const [name, design] of designs) {
    for (const kindle of [false, true]) {
      it(`${name}${kindle ? ' (Kindle)' : ''}`, () => {
        const css = epubCss({ design, fontSize: 11, paragraphStyle: 'indent', dropCaps: true, kindle });
        expect(auditEpubCss(css, { kindle })).toEqual([]);
      });
    }
  }
});
