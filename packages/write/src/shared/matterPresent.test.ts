import { describe, expect, it } from 'vitest';
import { presentMatter } from './matterPresent';
import { defaultBookDetails } from './export/model';

describe('which matter pages a book has', () => {
  it('counts a page filled in and a page written as a chapter', () => {
    const d = defaultBookDetails({ title: 'T', author: 'A' });
    d.copyright.year = '2026';
    expect(presentMatter(d, '# One\n\n# About the Author\n\nHi.')).toEqual(['title', 'copyright', 'about']);
    expect(presentMatter(defaultBookDetails(), '# One')).not.toContain('about');
    const marked = defaultBookDetails();
    marked.back.about.chapter = 'A word from me';
    expect(presentMatter(marked, '# One\n\n# A Word From Me')).toContain('about');
  });
});
