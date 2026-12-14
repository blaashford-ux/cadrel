import { useEffect, useState } from 'react';
import { libraryFamilies, type LibraryFace } from '../shared/export/fontLibrary';
import { setLibraryFonts } from '../shared/export/fonts';

let faces: LibraryFace[] | null = null;
let loading: Promise<LibraryFace[]> | null = null;
const listeners = new Set<() => void>();

/** Tells this window what the Studio font library holds, so font pickers and samples know about uploaded families. */
function apply(next: LibraryFace[]): LibraryFace[] {
  faces = next;
  setLibraryFonts(libraryFamilies(next, ''));
  listeners.forEach((l) => l());
  return next;
}

export function refreshFontLibrary(): Promise<LibraryFace[]> {
  return (loading = window.cadrelWrite
    .fontLibrary()
    .then(apply)
    .catch(() => apply(faces ?? []))
    .finally(() => void (loading = null)));
}

/** The library's faces on this computer (empty until read), and a way to read them again after an upload. */
export function useFontLibrary(): LibraryFace[] {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    if (faces === null && !loading) void refreshFontLibrary();
    return () => void listeners.delete(l);
  }, []);
  return faces ?? [];
}
