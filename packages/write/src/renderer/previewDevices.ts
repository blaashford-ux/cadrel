/**
 * The screens and reading themes the eBook preview can show. The widths are the device's page width in CSS pixels at a reader's default margins (about, not exact:
 * each reader app lays text out its own way, so this shows how the book's own styling holds up, not how any one app will paginate it).
 */
export interface PreviewDevice {
  id: 'kindle' | 'kobo' | 'iphone' | 'tablet';
  label: string;
  width: number;
  /** A black-and-white e-ink screen: the preview is drawn in greys. */
  eink: boolean;
  /** The bezel's corner radius, in pixels. */
  radius: number;
  /** The bezel's thickness, in pixels, and its colour. */
  bezel: number;
  bezelColour: string;
}

export const DEVICES: readonly PreviewDevice[] = [
  { id: 'kindle', label: 'Kindle Paperwhite', width: 420, eink: true, radius: 18, bezel: 14, bezelColour: '#1c1c1e' },
  { id: 'kobo', label: 'Kobo', width: 460, eink: true, radius: 14, bezel: 18, bezelColour: '#2b2b2e' },
  { id: 'iphone', label: 'Apple Books (iPhone)', width: 360, eink: false, radius: 38, bezel: 10, bezelColour: '#0b0b0d' },
  { id: 'tablet', label: 'Tablet', width: 620, eink: false, radius: 22, bezel: 16, bezelColour: '#111113' }
];

export interface PreviewTheme {
  id: 'light' | 'sepia' | 'dark';
  label: string;
  bg: string;
  fg: string;
  /** Colour of the dim backgrounds the book gives its boxes and bubbles. */
  tint: string;
}
export const THEMES: readonly PreviewTheme[] = [
  { id: 'light', label: 'Light', bg: '#fffdf8', fg: '#1d1b16', tint: '' },
  { id: 'sepia', label: 'Sepia', bg: '#f4ecd8', fg: '#5b4636', tint: 'rgba(91, 70, 54, 0.12)' },
  { id: 'dark', label: 'Dark', bg: '#16161a', fg: '#d6d3cc', tint: 'rgba(255, 255, 255, 0.09)' }
];

/** Style for the preview's shadow root: the page colours (and, for a dark or sepia page, the book's tinted boxes), and greys for e-ink. */
export function themeCss(theme: PreviewTheme, device: PreviewDevice): string {
  const tinted = theme.tint
    ? `.epub-page table.stats caption, .epub-page aside.box, .epub-page table.box, .epub-page div.texts p.msg, .epub-page div.letter { background: ${theme.tint} !important; border-color: ${theme.fg} !important; color: inherit; }\n.epub-page table.stats, .epub-page table.stats caption { border-color: ${theme.fg} !important; }\n`
    : '';
  return `.epub-page { background: ${theme.bg}; color: ${theme.fg}; }\n${tinted}${device.eink ? '.epub-page { filter: grayscale(1); }\n' : ''}`;
}
