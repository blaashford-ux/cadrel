import { describe, expect, it } from 'vitest';
import { addLine, lineAt, sentBy, speakers } from './messageLines';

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
