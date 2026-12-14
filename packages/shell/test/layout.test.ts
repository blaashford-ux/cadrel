import { describe, expect, it } from 'vitest';
import { moduleBounds, RAIL_WIDTH, SERIES_BAR_HEIGHT } from '../src/main/layout';
import { isModule, isPage, isSeriesPage, PAGES, SERIES_PAGES } from '../src/shared/api';

describe('layout', () => {
  it('a module fills everything to the right of the rail', () => {
    expect(moduleBounds({ width: 1200, height: 800 })).toEqual({ x: RAIL_WIDTH, y: 0, width: 1200 - RAIL_WIDTH, height: 800 });
  });
  it('inside a Series a module sits below the Series header', () => {
    expect(moduleBounds({ width: 1200, height: 800 }, SERIES_BAR_HEIGHT)).toEqual({ x: RAIL_WIDTH, y: SERIES_BAR_HEIGHT, width: 1200 - RAIL_WIDTH, height: 800 - SERIES_BAR_HEIGHT });
    expect(moduleBounds({ width: 100, height: 10 }, SERIES_BAR_HEIGHT).height).toBe(0);
  });
  it('never goes negative in a window narrower than the rail', () => {
    expect(moduleBounds({ width: 10, height: 0 })).toEqual({ x: RAIL_WIDTH, y: 0, width: 0, height: 0 });
  });
});

describe('pages', () => {
  it('knows which pages are modules', () => {
    expect(PAGES.filter(isModule)).toEqual(['write', 'market', 'finance']);
  });
  it('knows which pages are inside a Series: Write is, Market and Finance are not', () => {
    expect(SERIES_PAGES.every(isPage)).toBe(true);
    expect(isSeriesPage('write')).toBe(true);
    expect(isSeriesPage('overview')).toBe(true);
    expect(isSeriesPage('market')).toBe(false);
    expect(isSeriesPage('finance')).toBe(false);
    expect(isSeriesPage('home')).toBe(false);
  });
  it('rejects anything that is not a page', () => {
    expect(isPage('home')).toBe(true);
    expect(isPage('settings')).toBe(true);
    expect(isPage('billing')).toBe(false);
    expect(isPage(42)).toBe(false);
    expect(isPage(null)).toBe(false);
  });
});
