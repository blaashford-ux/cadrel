// Text meets 4.5:1 on every surface it sits on, in the shipped themes and every preset (docs/UX-PLAN.md G2).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, DEFAULT_THEMES, PRESETS, themeVars, type Scheme } from './theme';

const all: [string, Scheme, (typeof PRESETS)[number]['colors']][] = [['default light', 'light', DEFAULT_THEMES.light], ['default dark', 'dark', DEFAULT_THEMES.dark], ...PRESETS.map((p) => [p.id, p.scheme, p.colors] as [string, Scheme, typeof p.colors])];

describe('readable text', () => {
  it.each(all)('%s', (_id, scheme, colors) => {
    const v = themeVars(colors, scheme);
    for (const surface of [v['--bg']!, v['--panel']!, v['--raised']!, v['--shell']!]) expect(contrast(v['--muted']!, surface), `muted on ${surface}`).toBeGreaterThanOrEqual(4.5);
    for (const surface of [v['--bg']!, v['--panel']!, v['--raised']!]) {
      expect(contrast(v['--faint']!, surface), `faint on ${surface}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v['--gold']!, surface), `gold on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('the stylesheets ship the same text colours the theme works out', () => {
    for (const file of ['../renderer/styles.css', '../../../shell/src/renderer/styles.css']) {
      const css = fs.readFileSync(path.resolve(__dirname, file), 'utf8');
      const [light, dark] = css.split('@media (prefers-color-scheme: dark)');
      for (const [scheme, text] of [['light', light!], ['dark', dark!]] as const) {
        const v = themeVars(DEFAULT_THEMES[scheme], scheme);
        for (const k of ['--muted', '--faint', '--gold']) expect(new RegExp(`${k}: (#[0-9a-f]{6});`).exec(text)?.[1], `${file} ${scheme} ${k}`).toBe(v[k]);
      }
    }
  });
});
