import { describe, expect, it } from 'vitest';
import { DEFAULT_TEMPLATES, cleanTemplateItems, mergeItems, parseChecklist } from '../src';

const by = (text: string) => Object.fromEntries(parseChecklist(text).items.map((i) => [i.title, i]));

describe('parseChecklist', () => {
  it('reads timing written in the line, in several ways', () => {
    const r = by(`- Schedule the preorder posts - 3 weeks before launch
- [ ] Newsletter goes out two days before release
* Announce the book (launch day)
1. Thank readers 3 days after launch
- Reminder T-10
- Review sales 1 month post-launch
- Check links the day before launch`);
    expect(r['Schedule the preorder posts']!.offsetDays).toBe(-21);
    expect(r['Newsletter goes out']!.offsetDays).toBe(-2);
    expect(r['Announce the book']!.offsetDays).toBe(0);
    expect(r['Thank readers']!.offsetDays).toBe(3);
    expect(r['Reminder']!.offsetDays).toBe(-10);
    expect(r['Review sales']!.offsetDays).toBe(30);
    expect(r['Check links']!.offsetDays).toBe(-1);
  });

  it('takes timing from a heading for the lines under it, and an item\'s own timing wins', () => {
    const r = parseChecklist(`2 weeks before launch:
- Add community links to the back matter
- Set up the preorder
## Launch day
- Post on Facebook
- Email the list 3 days after`);
    const t = Object.fromEntries(r.items.map((i) => [i.title, i.offsetDays]));
    expect(t).toEqual({ 'Add community links to the back matter': -14, 'Set up the preorder': -14, 'Post on Facebook': 0, 'Email the list': 3 });
    expect(r.notes).toEqual([]);
  });

  it('guesses who it is for and what it needs, and marks optional items', () => {
    const r = by(`- Add community links to the back matter, 5 weeks before
- Schedule preorder posts on social media, 3 weeks before
- Final cover approved, 8 weeks before
- Send ARC copies to readers, 6 weeks before
- EPUB passes Preflight, 2 weeks before
- Order swag (optional), 2 weeks before
- Launch day`);
    expect(r['Add community links to the back matter']).toMatchObject({ role: 'author', required: true, requirement: { kind: 'manual' } });
    expect(r['Schedule preorder posts on social media']).toMatchObject({ role: 'marketing' });
    expect(r['Final cover approved']!.requirement).toEqual({ kind: 'cover_approved' });
    expect(r['Send ARC copies to readers']!.requirement).toEqual({ kind: 'arc', minReaders: 10 });
    expect(r['EPUB passes Preflight']!.requirement).toEqual({ kind: 'preflight_clear' });
    expect(r['Order swag']).toMatchObject({ required: false });
    expect(r['Launch day']).toMatchObject({ offsetDays: 0, deadline: true });
  });

  it('says what it had to guess, orders by day, and gives items valid unique keys', () => {
    const r = parseChecklist(`- Same thing 2 weeks before
- Same thing 1 week before
- Something with no timing`);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toContain('no timing');
    expect(r.items.map((i) => i.offsetDays)).toEqual([-14, -7, -7]);
    expect(new Set(r.items.map((i) => i.key)).size).toBe(3);
    expect(() => cleanTemplateItems(r.items)).not.toThrow();
  });

  it('takes "launch day" as a time only when it stands apart, not when it begins the title', () => {
    const r = by('Launch day posts - launch day\nLaunch day: send the newsletter\nLaunch day posts');
    expect(r['Launch day posts']).toMatchObject({ offsetDays: 0 });
    expect(Object.keys(r)).toEqual(expect.arrayContaining(['Send the newsletter']));
    expect(r['Send the newsletter']!.offsetDays).toBe(0);
  });

  it('copes with nothing', () => {
    expect(parseChecklist('  \n \n').items).toEqual([]);
    expect(parseChecklist('').notes[0]).toContain('No checklist');
  });

  it('the shipped prelaunch checklist is valid', () => {
    const d = DEFAULT_TEMPLATES.find((t) => t.key === 'prelaunch_checklist')!;
    expect(cleanTemplateItems(d.items)).toHaveLength(d.items.length);
  });
});

describe('mergeItems', () => {
  it('adds new items, skips ones with the same title, renames clashing keys, keeps dependencies pointing earlier', () => {
    const have = cleanTemplateItems([{ key: 'a', title: 'A', offsetDays: -10, required: true }, { key: 'b', title: 'B', offsetDays: -5, required: true, dependsOn: ['a'] }]);
    const { items, skipped } = mergeItems(have, [
      { key: 'a', title: 'New A', offsetDays: -20, required: true },
      { key: 'b2', title: 'b', offsetDays: -1, required: true }
    ]);
    expect(skipped).toEqual(['b']);
    expect(items.map((i) => i.key)).toEqual(['a_2', 'a', 'b']);
    expect(() => cleanTemplateItems(items)).not.toThrow();
  });
});
