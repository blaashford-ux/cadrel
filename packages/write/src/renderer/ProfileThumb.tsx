import { useEffect, useRef, useState } from 'react';
import { applyDesign, type DesignSet } from '../shared/designSets';
import type { BookDetails } from '../shared/export/model';
import type { FormatProfile } from '../shared/formatProfiles';
import { FRAME_CSS, useEpubFonts } from './previewFrame';

/** A small picture of a profile: the Book's first chapter opening in that profile's design. */
export function ProfileThumb({ file, details, profile, designs }: { file: string; details: BookDetails; profile: FormatProfile; designs: DesignSet[] }) {
  const api = window.cadrelWrite;
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<{ css: string; html: string; fonts: string[] } | null>(null);
  const key = JSON.stringify([profile.design, details.export.sceneBreak, details.title]);
  useEffect(() => {
    if (!api.previewExport) return;
    let live = true;
    const d = profile.design ? applyDesign(details, { design: profile.design }, designs) : details;
    void api.previewExport(file, d).then(
      (r) => {
        const pages = r.preview?.pages ?? [];
        const page = pages.find((p) => p.kind === 'chapter') ?? pages[0];
        if (live && r.preview && page) setShown({ css: r.preview.css, html: page.html, fonts: r.preview.fonts });
      },
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [file, key, designs.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEpubFonts(shown?.fonts ?? []);
  useEffect(() => {
    const el = host.current;
    if (!el || !shown) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${FRAME_CSS}\n${shown.css}\n.epub-page{--page-w:360px;width:360px;height:480px;margin:0;overflow:hidden;box-shadow:none;transform:scale(.25);transform-origin:0 0}</style><section class="epub-page" data-kind="chapter"><div class="epub-body">${shown.html}</div></section>`;
  }, [shown]);
  return <div ref={host} className="profile-thumb" aria-hidden="true" />;
}
