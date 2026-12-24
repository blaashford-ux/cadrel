import { describe, expect, it } from 'vitest';
import { parseManuscript } from './manuscript';

const sides = (body: string) => JSON.stringify(parseManuscript(`# One\n\n::: texts\n${body}\n:::\n`)).match(/"side":"\w+"/g)!.map((s) => s.slice(8, -1));

describe('which side a text message is on', () => {
  it('puts “You” on the right, also on its own or speaking first', () => {
    expect(sides('You: Sure.')).toEqual(['right']);
    expect(sides('You: Hi\nJuna: Hey')).toEqual(['right', 'left']);
    expect(sides('Juna: Hey\nMe: Hi')).toEqual(['left', 'right']);
  });
  it('otherwise keeps the first speaker on the left', () => {
    expect(sides('Juna: Hey\nParker: Hi\nJuna: Yo')).toEqual(['left', 'right', 'left']);
  });
});
