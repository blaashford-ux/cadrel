/** Where the module views sit inside the window. The rail is the shell's own page on the left; a module fills the rest. */
export const RAIL_WIDTH = 64;
/** The Series header (◀ Studio, the Series' name, its Book tabs) across the top while a Series is open; a module view sits below it. */
export const SERIES_BAR_HEIGHT = 44;

export interface Size {
  width: number;
  height: number;
}
export interface Rect extends Size {
  x: number;
  y: number;
}

/** The area a module's view occupies, given the window's content size, and how much is taken off the top (the Series header, when one shows). */
export function moduleBounds(content: Size, top = 0): Rect {
  return { x: RAIL_WIDTH, y: top, width: Math.max(0, content.width - RAIL_WIDTH), height: Math.max(0, content.height - top) };
}
