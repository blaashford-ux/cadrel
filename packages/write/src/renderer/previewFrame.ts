import { useEffect } from 'react';
import { fontService } from './fontService';

const loadedFonts = new Set<string>();
/** The bundled fonts the EPUB embeds, loaded into this window so the preview shows them (installed fonts need nothing). */
export function useEpubFonts(families: string[]) {
  const key = families.join('|');
  useEffect(() => {
    if (typeof FontFace === 'undefined') return;
    for (const fam of families) {
      if (loadedFonts.has(fam)) continue;
      loadedFonts.add(fam);
      void fontService
        .preview(fam)
        .then((url) => {
          if (!url) return;
          const face = new FontFace(fam, `url(${url})`);
          return face.load().then((f) => void document.fonts.add(f));
        })
        .catch(() => loadedFonts.delete(fam));
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

export const FRAME_CSS = `
:host { display: block; }
.epub-page { box-sizing: border-box; width: var(--page-w); margin: 0 auto 6px; padding: 30px 26px 34px; background: #fffdf8; color: #1d1b16; border-radius: 6px; box-shadow: 0 2px 12px rgba(0, 0, 0, 0.18); line-height: 1.45; }
.epub-page.short { min-height: calc(var(--page-w) * 1.4); }
.epub-page[data-kind="cover"] { padding: 0; overflow: hidden; }
.epub-page[data-kind="cover"] p.cover { margin: 0; }
.epub-page[data-kind="cover"] img.cover { display: block; width: 100%; }
.page-tag { width: var(--page-w); margin: 18px auto 6px; font: 600 10.5px/1.2 system-ui, sans-serif; letter-spacing: 0.06em; text-transform: uppercase; color: var(--tag, #8a857a); }
.page-tag:first-child { margin-top: 0; }
.epub-page.focus { box-shadow: 0 0 0 2px var(--accent, #6b5bd6), 0 2px 12px rgba(0, 0, 0, 0.18); }
a { color: inherit; }
#toc a { cursor: pointer; text-decoration: underline dotted; }
img { max-width: 100%; }
`;

/** The book's pages drawn with the EPUB's stylesheet, inside a shadow root so neither the app's styles nor the book's leak across. */
