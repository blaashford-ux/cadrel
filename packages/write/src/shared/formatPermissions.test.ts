import { describe, expect, it } from 'vitest';
import { anyCapability, FORMAT_CHANNEL_CAPS, refusalFor } from './formatPermissions';

const holding = (...caps: string[]) => async (c: string) => caps.includes(c);

describe('format permissions', () => {
  it('lets a Formatter change the design and export but not manage design sets', async () => {
    const formatter = holding('format.edit', 'format.export');
    expect(await anyCapability(FORMAT_CHANNEL_CAPS['export:saveDetails'], formatter)).toBe(true);
    expect(await anyCapability(FORMAT_CHANNEL_CAPS['design:link'], formatter)).toBe(true);
    expect(await anyCapability(FORMAT_CHANNEL_CAPS['export:run'], formatter)).toBe(true);
    expect(await anyCapability(FORMAT_CHANNEL_CAPS['export:lorem'], formatter)).toBe(true);
    expect(await anyCapability(FORMAT_CHANNEL_CAPS['design:save'], formatter)).toBe(false);
  });
  it('keeps an Author able to save details and export, but not to change editions or design sets', async () => {
    const author = holding('manuscript.write');
    expect(await anyCapability(FORMAT_CHANNEL_CAPS['export:saveDetails'], author)).toBe(true);
    expect(await anyCapability(FORMAT_CHANNEL_CAPS['export:run'], author)).toBe(true);
    expect(await anyCapability(FORMAT_CHANNEL_CAPS['export:lorem'], author)).toBe(true);
    expect(await anyCapability(FORMAT_CHANNEL_CAPS['editions:save'], author)).toBe(false);
    expect(await anyCapability(FORMAT_CHANNEL_CAPS['design:delete'], author)).toBe(false);
  });
  it('never lets format.edit write the manuscript, and says what was refused', async () => {
    expect(Object.keys(FORMAT_CHANNEL_CAPS).every((c) => !c.startsWith('fs:'))).toBe(true);
    expect(refusalFor('design:save')).toMatch(/design sets/);
  });
});
