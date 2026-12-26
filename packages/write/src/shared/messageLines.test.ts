import { describe, expect, it } from 'vitest';
import { otherSpeaker, swapSides, pictureAlt, withPicture, withPictureAlt, addLine, lineAt, sentBy, speakers } from './messageLines';

describe('message and stat lines', () => {
  const body = 'Mara: are you there\nstill nothing\nJon: here';
  it('lists who has spoken and gives a line a sender without losing its words', () => {
    expect(speakers(body)).toEqual(['Mara', 'Jon']);
    expect(sentBy(body, 1, 'Jon')).toBe('Mara: are you there\nJon: still nothing\nJon: here');
    expect(sentBy(body, 0, 'Jon')).toBe('Jon: are you there\nstill nothing\nJon: here');
  });
  it('adds a line at the end and finds the line under a place', () => {
    expect(addLine('a\n', 'b')).toBe('a\nb');
    expect(lineAt(body, body.indexOf('still') + 3)).toBe(1);
  });
});

describe('swapping sides and pictures', () => {
  it('trades “Me” and the other person, only when there is exactly one other, and keeps every word', () => {
    expect(swapSides('Mara: hi\nMe: hello')).toBe('Me: hi\nMara: hello');
    expect(otherSpeaker('Mara: hi\nJon: yo\nMe: k')).toBeNull();
    expect(swapSides('a line')).toBe('a line');
  });
  it('changes a picture’s description or source and keeps the other', () => {
    const b = '![A cat](art:1)';
    expect(pictureAlt(b)).toBe('A cat');
    expect(withPictureAlt(b, 'A dog')).toBe('![A dog](art:1)');
    expect(withPicture(b, 'art:2')).toBe('![A cat](art:2)');
  });
});
