// Dragging and resizing on the cover with a real mouse in a real browser: jsdom has no layout, so it cannot say whether a handle can be reached,
// whether the page moves under the pointer, or which layer is on top. Skipped where no Chromium can be launched.
import path from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/* eslint-disable @typescript-eslint/no-explicit-any */
let browser: any = null;
let page: any;

beforeAll(async () => {
  for (const mod of ['playwright', 'playwright-core']) {
    try {
      const { chromium } = (await import(mod)) as any;
      for (const o of [{}, { executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium' }]) {
        try { browser ??= await chromium.launch(o); } catch { /* try the next way */ }
      }
    } catch { /* not installed */ }
  }
  if (!browser) return;
  const out = await build({ entryPoints: [path.resolve(__dirname, 'coverDragEntry.tsx')], bundle: true, format: 'iife', write: false, outdir: 'out', platform: 'browser', target: 'es2022', jsx: 'automatic', logLevel: 'silent', loader: { '.woff2': 'empty', '.ttf': 'empty', '.png': 'empty' }, define: { 'process.env.NODE_ENV': '"production"' } });
  const text = (ext: string) => out.outputFiles.find((f) => f.path.endsWith(ext))!.text;
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(4000);
  // served from an address, so the page has storage
  await page.route('**/*', (r: any) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head></head><body><div id="host" style="padding:60px 20px 0 90px"></div></body></html>' }));
  await page.goto('http://cover.test/');
  await page.addStyleTag({ content: text('.css') });
  await page.addScriptTag({ content: text('.js') });
}, 60_000);
afterAll(async () => void (await browser?.close()));
beforeEach(async (ctx) => {
  if (!browser) ctx.skip();
  await page.setViewportSize({ width: 1440, height: 900 });
});

type F = { x: number; y: number; w: number; h: number; rot?: number };
type L = { shape?: string; text?: string; name: string; symbol?: string; frame: F; locked?: boolean };
/** Opens a saved design with these layers, bottom first. */
const open = async (layers: L[], canvas = { w: 1600, h: 2560 }, kind = 'ebook') => {
  await page.evaluate(({ layers, canvas, kind }: any) => {
    const b = (window as any).bench;
    let d = b.newDesign(kind, canvas);
    for (const l of layers) {
      const f = { rot: 0, ...l.frame };
      d = b.addLayer(d, l.text ? b.newText(l.text, { name: l.name, frame: f }) : b.newShape(l.shape ?? 'rect', { name: l.name, frame: f, locked: !!l.locked, ...(l.symbol ? { symbol: l.symbol } : {}) }));
    }
    b.open(d);
  }, { layers, canvas, kind });
  await page.waitForSelector('.cv-stage');
  await page.waitForTimeout(80);
};
const stage = () => page.locator('.cv-stage').boundingBox();
/** The selected layer's frame, in fractions of the cover. */
const box = (): Promise<F | null> => page.evaluate(() => {
  const s = document.querySelector('.cv-sel');
  if (!s) return null;
  const vb = (document.querySelector('.cv-over') as SVGSVGElement).viewBox.baseVal;
  const n = (k: string) => Number(s.getAttribute(k));
  return { x: n('x') / vb.width, y: n('y') / vb.height, w: n('width') / vb.width, h: n('height') / vb.height };
});
const pick = (name: string) => page.locator('.cv-pick', { hasText: name }).click();
const picked = () => page.locator('.cv-layers li.on').innerText();
/** A drag from one point of the screen by so many pixels, with Alt held so nothing snaps. */
const drag = async (from: { x: number; y: number }, dx: number, dy: number, keys = true) => {
  if (keys) await page.keyboard.down('Alt');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const k of [0.25, 0.5, 0.75, 1]) await page.mouse.move(from.x + dx * k, from.y + dy * k);
  await page.mouse.up();
  if (keys) await page.keyboard.up('Alt');
};
const at = async (x: number, y: number) => { const s = await stage(); return { x: s.x + x * s.width, y: s.y + y * s.height }; };
const handle = async (id: string) => { const b = await page.locator(`[data-handle=${id}]`).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

describe('moving', () => {
  it('goes exactly as far as the pointer, also on the drag that first selects it', async () => {
    await open([{ name: 'Card', frame: { x: 0.3, y: 0.3, w: 0.3, h: 0.2 } }]);
    const s = await stage();
    await drag(await at(0.45, 0.4), 60, 40);
    const b = (await box())!;
    expect(b.x - 0.3).toBeCloseTo(60 / s.width, 2);
    expect(b.y - 0.3).toBeCloseTo(40 / s.height, 2);
  });
  it('does not move the cover on the page when something is selected', async () => {
    await open([{ name: 'Card', frame: { x: 0.3, y: 0.3, w: 0.3, h: 0.2 } }]);
    const before = await stage();
    await pick('Card');
    expect(await stage()).toEqual(before);
  });
  it('moves what is inside a frame, not the frame drawn round it', async () => {
    await open([{ name: 'Card', frame: { x: 0.3, y: 0.3, w: 0.3, h: 0.2 } }, { name: 'Border', shape: 'symbol', symbol: 'frame-line', frame: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 } }]);
    await drag(await at(0.45, 0.4), 40, 0);
    expect(await picked()).toContain('Card');
    await page.mouse.click((await at(0.105, 0.5)).x, (await at(0.105, 0.5)).y);
    expect(await picked()).toContain('Border');
  });
  it('moves the layer picked in the list when a bigger one lies over it, and a plain click still picks the one on top', async () => {
    await open([{ name: 'Card', frame: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 } }, { name: 'Glass', frame: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }]);
    await pick('Card');
    await drag(await at(0.47, 0.47), 40, 0);
    expect(await picked()).toContain('Card');
    expect((await box())!.x).toBeGreaterThan(0.45);
    const p = await at(0.6, 0.47);
    await page.mouse.click(p.x, p.y);
    expect(await picked()).toContain('Glass');
  });
  it('moves a small or thin element from its middle instead of resizing it', async () => {
    for (const frame of [{ x: 0.4, y: 0.4, w: 0.05, h: 0.02 }, { x: 0.2, y: 0.5, w: 0.6, h: 0.006 }]) {
      await open([{ name: 'Mark', frame }]);
      await pick('Mark');
      await drag(await at(frame.x + frame.w / 2, frame.y + frame.h / 2), 50, 50);
      const b = (await box())!;
      expect(b.w).toBeCloseTo(frame.w, 3);
      expect(b.h).toBeCloseTo(frame.h, 3);
      expect(b.y).toBeGreaterThan(frame.y + 0.03);
    }
  });
  it('says why a locked layer does not move', async () => {
    await open([{ name: 'Card', locked: true, frame: { x: 0.3, y: 0.3, w: 0.3, h: 0.2 } }]);
    await pick('Card');
    await drag(await at(0.45, 0.4), 40, 0);
    expect(await page.locator('.cv').innerText()).toContain('Card is locked');
  });
});

describe('resizing', () => {
  it('works from a handle at the very edge of the cover, and from one past it', async () => {
    await open([{ name: 'Sky', frame: { x: 0, y: 0, w: 1, h: 1 } }]);
    await pick('Sky');
    const e = await handle('se');
    await drag({ x: e.x + 3, y: e.y + 3 }, -60, -60);
    expect((await box())!.w).toBeLessThan(0.95);
    await open([{ name: 'Sky', frame: { x: -0.4, y: -0.3, w: 1.8, h: 1.6 } }]);
    await pick('Sky');
    for (const n of ['se', 'nw', 'e']) {
      const b = (await box())!;
      const h = await handle(n);
      const way = n === 'nw' ? 40 : -40;
      await drag(h, way, way);
      expect((await box())!.w, `handle ${n}`).toBeLessThan(b.w - 0.03);
    }
  });
  it('does not jump when the handle is taken off its centre', async () => {
    await open([{ name: 'Card', frame: { x: 0.3, y: 0.3, w: 0.3, h: 0.2 } }]);
    await pick('Card');
    const s = await stage();
    const h = await handle('e');
    await drag({ x: h.x + 7, y: h.y }, 30, 0);
    expect((await box())!.w - 0.3).toBeCloseTo(30 / s.width, 2);
  });
  it('makes a line longer without making it thicker', async () => {
    await open([{ name: 'Rule', shape: 'line', frame: { x: 0.2, y: 0.5, w: 0.4, h: 0.006 } }]);
    await pick('Rule');
    await drag(await handle('e'), 40, 0);
    const b = (await box())!;
    expect(b.w).toBeGreaterThan(0.45);
    expect(b.h).toBeCloseTo(0.006, 4);
  });
  it('turns an element that touches the top of the cover', async () => {
    await open([{ name: 'Card', frame: { x: 0.3, y: 0, w: 0.3, h: 0.2 } }]);
    await pick('Card');
    const b = await page.locator('[data-handle=rotate]').boundingBox();
    await drag({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, 60, 0);
    expect(await page.locator('.cv-sel[transform^=rotate]').count()).toBe(1);
  });
});

describe('the room the cover has', () => {
  it('fits a saved design between the panels, at every window size, so no part of it is under something else', async () => {
    for (const [w, h] of [[1440, 900], [1280, 720], [1120, 700]] as const) {
      await page.setViewportSize({ width: w, height: h });
      for (const [canvas, kind] of [[{ w: 1600, h: 2560 }, 'ebook'], [{ w: 3900, h: 2775 }, 'paperback']] as const) {
        await open([{ name: 'Card', frame: { x: 0.3, y: 0.3, w: 0.3, h: 0.2 } }], canvas, kind);
        const covered = await page.evaluate(() => {
          const s = document.querySelector('.cv-stage')!;
          const r = s.getBoundingClientRect();
          return [[0.01, 0.5], [0.99, 0.5], [0.5, 0.01], [0.5, 0.99], [0.99, 0.99]].filter(([x, y]) => !s.contains(document.elementFromPoint(r.left + x! * r.width, r.top + y! * r.height)));
        });
        expect(covered, `${kind} at ${w}×${h}`).toEqual([]);
      }
    }
  });
});
