import { describe, expect, it } from 'vitest';
import { defaultBookDetails } from '../shared/export/model';
import { fixFor } from './problemFixes';

describe('fixes for the problems Format shows', () => {
  it('points each known problem at the step that holds it', () => {
    expect(fixFor('“Chapter 1”: the image “art:x” has no alt text')).toMatchObject({ step: 'book' });
    expect(fixFor('“A”: the picture “art:y” is not approved in Art; version 2 (the latest) was used.')).toMatchObject({ step: 'book' });
    expect(fixFor('The book needs a title (Book Details → Title page).')).toMatchObject({ step: 'front' });
    expect(fixFor('Choose at least one output (Editions).')).toMatchObject({ step: 'editions' });
    expect(fixFor('There are no chapters to export. Every chapter needs a Heading 1 (a line starting with “# ”).')).toMatchObject({ step: 'book' });
    expect(fixFor('The cover image isn’t a JPEG or PNG, so it was left out.')).toMatchObject({ step: 'book' });
  });
  it('offers the change itself where one change resolves it', () => {
    const d = defaultBookDetails();
    d.back.patreon.enabled = true;
    const f = fixFor('The Patreon page is switched on, but your profile has no Patreon link, so it was left out. Add one in your Profile.');
    expect(f && 'edit' in f).toBe(true);
    if (f && 'edit' in f) f.edit(d);
    expect(d.back.patreon.enabled).toBe(false);
    d.export.pdf.font = 'Nonesuch';
    const g = fixFor('The font “Nonesuch” isn’t installed on this computer, so the print PDF used Crimson Pro instead.');
    if (g && 'edit' in g) g.edit(d);
    expect(d.export.pdf.font).not.toBe('Nonesuch');
  });
  it('has a fix for every F5 problem', () => {
    expect(fixFor('The link for “Book Two” goes to Amazon, so it was left out of the Kobo edition (a store\'s edition can\'t link to another store). Add a link for this store to the title.')).toMatchObject({ step: 'back' });
    expect(fixFor('The text links to Apple Books (https://books.apple.com/x), which a Amazon edition can\'t carry, so the link was taken out.')).toMatchObject({ step: 'book' });
    expect(fixFor('“Hardcover” and “Paperback” have the same ISBN. KDP needs a different ISBN for each format.')).toMatchObject({ step: 'editions' });
    expect(fixFor('The interior is 60 pages; KDP hardcovers need at least 75.')).toMatchObject({ step: 'editions' });
    expect(fixFor('The interior is 600 pages; KDP\'s maximum for hardcovers is 550.')).toMatchObject({ step: 'editions' });
    expect(fixFor('KDP doesn\'t offer a 5 × 8 in hardcover. Its hardcover sizes are 5.5 × 8.5 in.')).toMatchObject({ step: 'editions' });
    expect(fixFor('3 pictures have no alt text, so the EPUB can’t say its pictures are described (readers using a screen reader hear nothing for them).')).toMatchObject({ step: 'book' });
  });
  it('shows no button for a sentence it does not know', () => {
    expect(fixFor('Straight quotes were converted to typographic quotes.')).toBeNull();
  });
});
