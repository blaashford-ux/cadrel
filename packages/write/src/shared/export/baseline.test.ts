// What a finished book looks like, pinned for every starter design against every edition template, so that a change meant to touch only
// screens cannot alter an exported file unnoticed (docs/UX-PLAN.md, stage 0). A change that is meant to alter output updates the snapshot.
import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { STARTER_PROFILES } from '../formatProfiles';
import { ELEMENTS_MD } from './testing/elementsFixture';
import { assembleBook } from './assemble';
import { buildDocx } from './docx';
import { detailsForEdition, targetOf } from './editionDetails';
import { EDITION_TEMPLATES, editionFromTemplate } from './editions';
import { buildEpub } from './epub';
import { defaultBookDetails } from './model';
import { buildPrintHtml } from './printHtml';

const sha = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex').slice(0, 16);
/** A zip's entries, hashed one by one (the container itself carries clock times). */
const entries = (zip: Uint8Array) => Object.entries(unzipSync(zip)).sort(([a], [b]) => a.localeCompare(b)).map(([name, bytes]) => `${name} ${sha(name === 'docProps/core.xml' ? new TextDecoder().decode(bytes).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'DATE') : bytes)}`);
const env = { now: new Date('2031-01-01T00:00:00Z'), uuid: () => '123e4567-e89b-42d3-a456-426614174000' };

describe('export baseline', () => {
  for (const template of EDITION_TEMPLATES) {
    it(`${template.id} is unchanged`, async () => {
      const edition = editionFromTemplate(template, []);
      const base = defaultBookDetails({ title: 'Baseline', author: 'A. Author', year: 2031 });
      base.back.community.enabled = true;
      base.back.patreon.enabled = true;
      base.back.about = { ...base.back.about, enabled: true, text: 'Writes books.' };
      const details = detailsForEdition(base, edition);
      const made = assembleBook(ELEMENTS_MD, details, { ...env, edition: edition.id, target: targetOf(edition) });
      expect(made.errors).toEqual([]);
      const book = made.build!;
      const out =
        template.kind === 'ebook'
          ? entries(buildEpub(book))
          : [`print ${sha(buildPrintHtml(book, { trimKey: template.trim ?? '6x9', gutter: 0.5, outer: 0.5, top: 0.75, bottom: 0.75 }, { fontCss: '' }))}`];
      expect({ out, docx: entries(await buildDocx(book)) }).toMatchSnapshot();
    });
  }
  it('has the starter profiles it covers', () => expect(STARTER_PROFILES.map((p) => p.id)).toMatchSnapshot());
});
