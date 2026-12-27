import { describe, expect, it } from 'vitest';
import { isMatterHeading, sanitizeHeadingWords } from './matterPages';


describe('further heading words', () => {
  it('counts a page under a word the Studio added, and drops junk', () => {
    expect(sanitizeHeadingWords({ about: [' Meet the Author ', 'meet the author', 3], nope: ['x'], alsoBy: [] })).toEqual({ about: ['meet the author'] });
    expect(isMatterHeading('about', 'Meet the Author', ['meet the author'])).toBe(true);
    expect(isMatterHeading('about', 'Meet the Author')).toBe(false);
  });
});
