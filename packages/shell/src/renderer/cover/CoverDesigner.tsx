import { askName, formatDate, Tabs, Message } from '@cadrel/ui';
import { PACK_FOR_CHANNEL, PACKS, spineInches, type EditionSpec } from '@cadrel/kernel';
import { applyEditionSpec, coverVerdict, frontStart, WRAP_DPI } from '../../shared/cover/editionSize';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CoverDesignRow, CoverPicture, CoverOwnBook } from '../../shared/api';
import { align, centreOnSpine, distribute, LAYOUTS, matchSize, stack, titleBlock, type AlignHow, type BlockLayout } from '../../shared/cover/arrange';
import { addLayer, addScrim, clamp, DesignError, duplicate, EBOOK_SIZE, fontsUsed, layerOf, MAX_SIDE, newDesign, newImage, newShape, newText, parse, patchLayer, removeLayers, reorder, round, serialize, setFrame, solid, type CoverKind, type Design, type Frame, type ImageLayer, type Layer, type Paint, type ShapeKind } from '../../shared/cover/doc';
import { BLURB_FONT, PAIRINGS } from '../../shared/cover/fonts';
import { handleAt, HANDLES, handleSpots, hitTest, inFrame, inRect, snapAngle, toLocal, unionFrame } from '../../shared/cover/hit';
import { GROUP_NAME, libraryItem, LIBRARY, type LibraryGroup } from '../../shared/cover/library';
import { renderSvg } from '../../shared/cover/render';
import { linesFor, nearestScale, SAFE_MARGIN, snapAll, snapResize, SNAP_AT, type Handle, type SnapLine } from '../../shared/cover/snap';
import { centreIn, CLIP_KEY, copyText, paste, styleOf, stylePatch } from '../../shared/cover/clipboard';
import { wrapParts } from '../../shared/cover/snap';
import { readSpine } from '../../shared/cover/readTemplate';
import { spineFractions } from '../../shared/cover/editionSize';
import { ebookIntoWrap, templateDisagrees, wrapGuides } from '../../shared/cover/wrapGuides';
import { LayerMenu, type MenuEntry } from './LayerMenu';
import { fitTextFrames, type Measure } from '../../shared/cover/text';
import { canRedo, canUndo, commit, redo, settle, startHistory, undo, type History } from '../../shared/cover/history';
import { PaintEditor, Properties, type Edit } from './Panels';
import { coverApi, FontBook, installedFonts, makeMeasure, paletteFromUrl, Pictures, rasterisePdf, pixelsOf, readFileBytes, renderPictures, thumbnailUrl } from './runtime';
import { clearDraft, draftKey, readDraft, writeDraft } from './draft';
import './cover.css';

/** What the designer draws with. The page's own are used unless a test gives others. */
export interface Deps {
  pics: Pictures;
  fonts: FontBook;
  measure: Measure;
  render: typeof renderPictures;
  thumb: typeof thumbnailUrl;
  palette: typeof paletteFromUrl;
  system: () => string[];
  pdf: typeof rasterisePdf;
  pixels: typeof pixelsOf;
}
export interface DesignerProps {
  projectId: string;
  projectName: string;
  kind: CoverKind;
  /** A design to open; without one a new design is started. */
  openPath?: string | null;
  /** A picture to start a new design from: it is laid on the canvas as the first layer. */
  startPicture?: string | null;
  /** A new wrap started from the book: sized from its edition (the one asked for, or the first). `blank` leaves it as it is. */
  fromBook?: { bookKey: string; editionId: string } | 'first' | 'blank';
  fields: { title: string; series: string; author: string };
  pictures: CoverPicture[];
  /** The print editions Write has published: a paperback wrap can be sized from one. */
  editions?: EditionSpec[];
  editionsError?: string;
  /** This Book's own manuscripts and their print editions, laid out or not. */
  own?: CoverOwnBook[];
  may: { write: boolean };
  /** Called when the person leaves; `saved` says whether anything was saved, so the page can reload. */
  onClose: (saved: boolean) => void;
  deps?: Partial<Deps>;
}

const PAPERBACK_SIZE = { w: 3900, h: 2775 };
const message = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const base = (p: string) => p.split('/').pop() ?? p;

type Drag =
  /** `under` is the layer on top at that point when it is not the one being moved: a click that moves nothing picks it. */
  | { kind: 'move'; start: { x: number; y: number }; ids: string[]; orig: Map<string, Frame>; moved: boolean; under: string | null }
  /** `off` is how far from the edge itself the handle was taken, so the edge does not jump to the pointer. */
  | { kind: 'resize'; handle: Handle; id: string; orig: Frame; size: number | null; off: { u: number; v: number } }
  /** `from` is the pointer's angle about the middle when it began. */
  | { kind: 'rotate'; id: string; orig: Frame; from: number }
  | { kind: 'marquee'; start: { x: number; y: number }; add: boolean }
  | { kind: 'region'; which: 'back' | 'front' };

/** How far past the cover the pointer still works, in screen pixels (the padding of `.cv-pad`), and where the outermost handles sit. */
const PAD = 18;
const EDGE = 10;
const CURSOR: Record<Handle | 'rotate', string> = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', rotate: 'grab' };

type LeftTab = 'add' | 'library' | 'title' | 'cover';

export function CoverDesigner(props: DesignerProps) {
  const { projectId, projectName, kind, openPath, fields, may, onClose } = props;
  const deps = useMemo<Deps>(() => {
    const d = props.deps ?? {};
    return { pics: d.pics ?? new Pictures(), fonts: d.fonts ?? new FontBook(), measure: d.measure ?? makeMeasure(), render: d.render ?? renderPictures, thumb: d.thumb ?? thumbnailUrl, palette: d.palette ?? paletteFromUrl, system: d.system ?? installedFonts, pdf: d.pdf ?? rasterisePdf, pixels: d.pixels ?? pixelsOf };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { pics, fonts, measure } = deps;
  const system = useMemo(() => deps.system(), [deps]);

  const initialKey = draftKey(projectId, openPath ?? null, kind);
  /** Work left unsaved earlier (the page was redrawn, the window reloaded): a new cover starts from it. */
  const restored = useMemo(() => {
    if (openPath) return null;
    const d = readDraft(initialKey);
    if (!d) return null;
    try {
      return { design: parse(d.design), name: d.name };
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const blank = useMemo(() => newDesign(kind, kind === 'paperback' ? PAPERBACK_SIZE : EBOOK_SIZE), [kind]);
  const [h, setH] = useState<History<Design>>(() => startHistory(restored?.design ?? blank));
  const design = h.present;
  const designRef = useRef(design);
  designRef.current = design;
  // what counts as saved: a restored draft is not
  const saved = useRef<Design>(restored ? blank : design);
  const [sel, setSel] = useState<string[]>([]);
  const selRef = useRef<string[]>([]);
  selRef.current = sel;
  const [name, setName] = useState(restored?.name ?? '');
  const [designPath, setDesignPath] = useState<string | null>(openPath ?? null);
  /** Where this design's draft is kept: under its file once it has one (so a saved cover's later edits never come back as a new cover). */
  const key = draftKey(projectId, designPath, kind);
  const [loading, setLoading] = useState(!!openPath);
  const [notes, setNotes] = useState<string[]>(restored ? ['Your unsaved work from before was restored.'] : []);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [didSave, setDidSave] = useState(false);
  const [closing, setClosing] = useState(false);
  const [tab, setTab] = useState<LeftTab>('add');
  const [tick, setTick] = useState(0);
  const [hits, setHits] = useState<SnapLine[]>([]);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [safe, setSafe] = useState(true);
  const [marking, setMarking] = useState(false);
  const [alignTo, setAlignTo] = useState<'canvas' | 'selection' | 'back' | 'spine' | 'front'>('selection');
  const [extra, setExtra] = useState<CoverPicture[]>([]);
  const [palette, setPalette] = useState<string[]>([]);
  const [thumb, setThumb] = useState<string | null>(null);
  const [avail, setAvail] = useState({ w: 520, h: 740 });
  const [libGroup, setLibGroup] = useState<LibraryGroup>('dividers');
  const [block, setBlock] = useState({ layout: 'low' as BlockLayout, pairing: 'epic', ...fields, subtitle: '', author: fields.author || 'Author Name' });
  const dragRef = useRef<Drag | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  /** Where the cover was on the screen when the drag began: the page may move under the pointer, the drag must not. */
  const dragRect = useRef<DOMRect | null>(null);
  const padRef = useRef<HTMLDivElement | null>(null);
  const workRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);

  // an open cover learns of a new page count without being reopened (docs/UX-PLAN.md step 22)
  const [latest, setLatest] = useState<{ editions: EditionSpec[]; own: CoverOwnBook[]; editionsError?: string } | null>(null);
  const editionsError = latest ? latest.editionsError : props.editionsError;
  const editions = latest?.editions ?? props.editions ?? [];
  const own = latest?.own ?? props.own ?? [];
  const refresh = useCallback(async () => {
    const c = await window.cadrel?.cover?.context?.(props.projectId)?.catch(() => null);
    if (!c?.available) return null;
    const next = { editions: c.editions, own: c.own ?? [], editionsError: c.editionsError };
    setLatest(next);
    return next;
  }, [props.projectId]);
  useEffect(() => {
    if (kind !== 'paperback') return;
    const again = () => void refresh();
    const timer = setInterval(again, 15000);
    window.addEventListener('focus', again);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', again);
    };
  }, [kind, refresh]);
  // an eBook cover takes its size and shape from the store the edition is for
  const stores = [...new Set(own.flatMap((b) => b.stores ?? []))];
  const storeSize = (c: string) => PACKS[PACK_FOR_CHANNEL[c] ?? '']?.cover?.recommended;
  useEffect(() => {
    if (kind !== 'ebook' || openPath || restored || props.startPicture || stores.length !== 1) return;
    const size = storeSize(stores[0]!);
    const d = designRef.current;
    if (size && d.layers.length === 0 && (size.width !== d.canvas.w || size.height !== d.canvas.h)) edit((x) => ({ ...x, canvas: { w: size.width, h: size.height } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [others_, setDesigns] = useState<CoverDesignRow[]>([]);
  useEffect(() => void (kind === 'paperback' && window.cadrel?.cover?.context?.(props.projectId)?.then((c) => c?.available && setDesigns((c.designs ?? []).filter((x) => x.path !== designPath)), () => undefined)), [kind, props.projectId]);
  const copyEbook = async (p: string) => {
    try {
      const got = await window.cadrel.cover.open(p);
      const from = parse(got.text);
      if (from.kind !== 'ebook') return setError('That is not an eBook cover.');
      const next = ebookIntoWrap(designRef.current, from);
      if (!next) return setError('Size the wrap from the book or mark the template first, so its front is known.');
      edit(() => next);
      setError(null);
      setStatus('The eBook cover is on the front.');
    } catch (e) {
      setError(message(e));
    }
  };
  const verdict = useMemo(() => coverVerdict(design, editions), [design, editions]);
  const useEdition = (e: EditionSpec) => {
    const next = applyEditionSpec(designRef.current, e);
    if (!next) {
      setError('That edition has no page count, trim or paper to size a wrap from.');
      return;
    }
    edit(() => next);
    setStatus(`The wrap is now ${(next.canvas.w / WRAP_DPI).toFixed(2)} × ${(next.canvas.h / WRAP_DPI).toFixed(2)} in, with the spine marked by two guides.`);
  };
  /** The edition's size, laying it out first where it never has been or the book has changed since. */
  const [laying, setLaying] = useState<string | null>(null);
  const sizeFrom = async (book: CoverOwnBook, editionId: string, name: string) => {
    const find = (list: EditionSpec[]) => list.find((s) => s.bookKey === book.bookKey && s.editionId === editionId);
    const have = find(editions);
    if (have?.pages && have.madeAt >= book.changedAt) return useEdition(have);
    setError(null);
    setLaying(`Laying out ${name} to count its pages…`);
    try {
      const r = await window.cadrel.cover.layOut(book.bookKey, editionId);
      if (!r.ok) return setError(r.reason === 'Cancelled.' ? null : r.reason);
      const made = find((await refresh())?.editions ?? []);
      if (made) useEdition(made);
    } catch (e) {
      setError(message(e));
    } finally {
      setLaying(null);
    }
  };
  const ownKeys = new Set(own.map((b) => b.bookKey));
  const others = editions.filter((e) => e.pages && !ownKeys.has(e.bookKey));
  const editionRow = (e: EditionSpec) => (
    <li key={`${e.bookKey}|${e.editionId}`}>
      <span>{e.title || e.bookKey} · {e.name || e.kind} · {e.pages} pages, {e.trim}, {e.paper}</span>{' '}
      <button type="button" aria-label={`Size the wrap for ${e.title || e.bookKey}, ${e.name || e.kind}`} onClick={() => useEdition(e)}>Use this size</button>
    </li>
  );
  const sizedFrom = design.edition ? editions.find((s) => s.bookKey === design.edition!.bookKey && s.editionId === design.edition!.editionId) : undefined;
  const [bookGuides, setBookGuides] = useState<{ show: boolean; strength: number }>(() => {
    try {
      return { show: true, strength: 0.7, ...(JSON.parse(localStorage.getItem('cadrel.cover.guides') ?? '{}') as object) };
    } catch {
      return { show: true, strength: 0.7 };
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('cadrel.cover.guides', JSON.stringify(bookGuides));
    } catch {
      // not kept: they show as usual next time
    }
  }, [bookGuides]);
  const drawn = wrapGuides(design);
  const disagrees = templateDisagrees(design);
  // a new wrap for a book with one laid-out print edition starts at that edition's size; an existing cover never resizes by itself
  useEffect(() => {
    if (kind !== 'paperback' || openPath || restored || props.fromBook === 'blank') return;
    if (props.fromBook) {
      const want = typeof props.fromBook === 'object' ? props.fromBook : null;
      const book = want ? own.find((b) => b.bookKey === want.bookKey) : own.find((b) => b.editions.length);
      const ed = want ? book?.editions.find((x) => x.editionId === want.editionId) : book?.editions[0];
      if (book && ed) void sizeFrom(book, ed.editionId, ed.name || ed.kind);
      else setStatus('This book has no print edition to size from: add one on the Format page.');
      return;
    }
    const mine = (props.editions ?? []).filter((e) => e.pages && !!fields.title && e.title === fields.title);
    const d = designRef.current;
    if (mine.length === 1 && d.layers.length === 0 && !d.template && !d.edition) useEdition(mine[0]!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const dirty = design !== saved.current;
  const pictures = useMemo(() => [...props.pictures, ...extra].filter((p, i, a) => a.findIndex((q) => q.path === p.path) === i), [props.pictures, extra]);

  // ---- changing the design ----------------------------------------------------------------------------------------------------

  const edit: Edit = useCallback(
    (fn, key = null) =>
      setH((cur) => {
        let next = fn(cur.present);
        if (next === cur.present) return cur;
        next = fitTextFrames(next, measure);
        return commit(cur, next, key);
      }),
    [measure]
  );
  /** A change that is not the person's (a picture arrived, a font loaded): no step in the history. */
  const silent = useCallback((fn: (d: Design) => Design) => setH((cur) => { const next = fn(cur.present); if (next === cur.present) return cur; if (saved.current === cur.present) saved.current = next; return { ...cur, present: next }; }), []);
  const done = useCallback(() => setH((cur) => settle(cur)), []);

  // ---- opening -----------------------------------------------------------------------------------------------------------------

  useEffect(() => {
    if (!openPath) return;
    let live = true;
    coverApi().open(openPath).then(
      (o) => {
        if (!live) return;
        try {
          const d = parse(o.text);
          saved.current = d;
          // unsaved changes left from earlier are offered back by simply being there, and still count as unsaved
          const draft = readDraft(key);
          let shown = d;
          let restoredNote = false;
          if (draft && draft.design !== o.text) {
            try {
              shown = parse(draft.design);
              restoredNote = true;
            } catch {
              clearDraft(key);
            }
          }
          setH(startHistory(shown));
          setName(base(o.path).replace(/\.cadrel-cover\.json$/, ''));
          const n: string[] = [];
          for (const p of o.pictures) {
            if (p.state === 'missing') n.push(`${base(p.path)} is not in the files any more, so a grey box stands in for it.`);
            if (p.state === 'changed') n.push(`${base(p.path)} has a newer version than the one this design was saved with. It shows the newest; save to keep it.`);
          }
          if (restoredNote) n.push('Your unsaved changes from before were restored.');
          setNotes(n);
        } catch (e) {
          setError(e instanceof DesignError ? e.message : message(e));
        }
        setLoading(false);
      },
      (e) => { if (live) { setError(message(e)); setLoading(false); } }
    );
    return () => { live = false; };
  }, [openPath, key]);

  // pictures the design uses are read once, then drawn
  const paths = useMemo(() => [...new Set([...design.layers.flatMap((l) => (l.type === 'image' ? [l.src.path] : [])), ...(design.template ? [design.template.src.path] : [])])].sort().join('\n'), [design]);
  useEffect(() => {
    let live = true;
    for (const p of paths.split('\n').filter(Boolean)) {
      if (pics.get(p)) continue;
      void pics.load(p).then((l) => {
        if (!live || !l) return;
        setTick((t) => t + 1);
        // a picture's own size and version are what the design should remember
        silent((d) => ({ ...d, layers: d.layers.map((x) => (x.type === 'image' && x.src.path === p && (x.natural.w !== l.width || x.natural.h !== l.height) ? { ...x, natural: { w: l.width, h: l.height } } : x)) }));
      });
    }
    return () => { live = false; };
  }, [paths, pics, silent]);
  useEffect(() => () => { pics.dispose(); fonts.dispose(); }, [pics, fonts]);

  // fonts the design uses are loaded, and the text re-measured once they are
  const used = fontsUsed(design).join('|');
  useEffect(() => {
    let live = true;
    void fonts.ensure(used.split('|').filter(Boolean)).then(() => { if (live) { setTick((t) => t + 1); silent((d) => fitTextFrames(d, measure)); } }, () => undefined);
    return () => { live = false; };
  }, [used, fonts, measure, silent]);

  // the colours of the first picture, offered as swatches
  const firstImage = design.layers.find((l): l is ImageLayer => l.type === 'image');
  const firstPath = firstImage?.src.path;
  useEffect(() => {
    const p = firstPath ? pics.get(firstPath) : undefined;
    if (!p) { setPalette([]); return; }
    let live = true;
    deps.palette(p.url).then((c) => live && setPalette(c), () => live && setPalette([]));
    return () => { live = false; };
  }, [firstPath, tick, pics, deps]);

  // a small picture for the thumbnail strip, after the person pauses
  useEffect(() => {
    const t = setTimeout(() => {
      deps.thumb(designRef.current, pics, fonts, measure).then(setThumb, () => setThumb(null));
    }, 600);
    return () => clearTimeout(t);
  }, [design, tick, deps, pics, fonts, measure]);

  // unsaved work is kept as a draft while the person works, and dropped once it is saved
  const dirtyNow = design !== saved.current;
  useEffect(() => {
    if (!dirtyNow) return;
    const t = setTimeout(() => writeDraft(key, { v: 1, kind: designRef.current.kind, designPath, name, design: serialize(designRef.current), at: Date.now() }), 700);
    return () => clearTimeout(t);
  }, [design, dirtyNow, key, designPath, name]);

  // the room the canvas has. A saved design is drawn only once it has been read, so this waits for that.
  useEffect(() => {
    const el = workRef.current;
    if (loading || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      // on a narrow page the small pictures go below and the page scrolls
      const below = getComputedStyle(el).flexDirection === 'column';
      setAvail({ w: Math.max(160, el.clientWidth - 2 * PAD - (below ? 0 : 176)), h: Math.max(200, (below ? window.innerHeight * 0.7 : el.clientHeight) - 2 * PAD) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading]);

  const scale = Math.min(avail.w / design.canvas.w, avail.h / design.canvas.h);
  const shownW = Math.round(design.canvas.w * scale);
  const shownH = Math.round(design.canvas.h * scale);

  const svg = useMemo(() => renderSvg(design, { measure, imageHref: pics.href, withTemplate: true }), [design, measure, pics, tick]);

  // ---- selecting ---------------------------------------------------------------------------------------------------------------

  const selected = sel.map((id) => layerOf(design, id)).filter((l): l is Layer => !!l);
  const one = selected.length === 1 ? selected[0]! : null;
  useEffect(() => { setSel((s) => (s.every((id) => layerOf(design, id)) ? s : s.filter((id) => layerOf(design, id)))); }, [design]);

  // ---- adding things -----------------------------------------------------------------------------------------------------------

  const addAndSelect = (l: Layer) => { edit((d) => addLayer(d, l)); setSel([l.id]); };
  const addText = (title: boolean) =>
    addAndSelect(title ? newText('Title', { name: 'Title', size: 0.09, frame: { x: 0.1, y: 0.4, w: 0.8, h: 0.1, rot: 0 } }) : newText('Your words here', { name: 'Text', size: 0.035, font: 'Montserrat', weight: 400, tracking: 0.12, upper: true, frame: { x: 0.1, y: 0.55, w: 0.8, h: 0.05, rot: 0 } }));
  /** A block of running text to write the blurb in: on the back cover of a paperback, inside its margins. */
  const addBlurb = () => {
    const back = design.kind === 'paperback' ? (frontStart(design) ?? 0.5) : 1;
    const w = round(back * 0.76);
    addAndSelect(newText('Write your blurb here.\n\nLeave an empty line between paragraphs.', { name: 'Blurb', font: BLURB_FONT, weight: 400, size: 0.02, tracking: 0, leading: 1.3, align: 'left', frame: { x: round((back - w) / 2), y: 0.2, w, h: 0.1, rot: 0 } }));
  };
  const addShape = (shape: ShapeKind) => {
    const s = newShape(shape);
    addAndSelect(shape === 'line' ? s : { ...s, frame: { ...s.frame, h: round((s.frame.w * design.canvas.w) / design.canvas.h) } });
  };
  const addSymbol = (id: string) => {
    const item = libraryItem(id);
    if (!item) return;
    const wide = item.vb.w / item.vb.h;
    const frameShape = item.group === 'frames';
    const w = frameShape ? 0.9 : wide > 2.5 ? 0.5 : wide > 1.2 ? 0.34 : 0.22;
    const hh = frameShape ? 0.9 * design.canvas.w * (item.vb.h / item.vb.w) / design.canvas.h : (w * design.canvas.w * item.vb.h) / item.vb.w / design.canvas.h;
    addAndSelect(newShape('symbol', { symbol: id, name: item.name, frame: { x: round((1 - w) / 2), y: round(frameShape ? (1 - hh) / 2 : 0.45), w, h: round(hh), rot: 0 } }));
  };
  const addPicture = async (path: string) => {
    setError(null);
    const l = await pics.load(path);
    if (!l) return setError(`${base(path)} could not be read as a picture.`);
    setTick((t) => t + 1);
    addAndSelect(newImage({ path, hash: l.hash }, { w: l.width, h: l.height }, designRef.current.canvas, base(path).replace(/\.[^.]+$/, '')));
  };
  // a new design started from a picture already in the project's files
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !props.startPicture || openPath || restored) return;
    started.current = true;
    void addPicture(props.startPicture);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const replacePicture = async (layerId: string, path: string) => {
    const l = await pics.load(path);
    if (!l) return setError(`${base(path)} could not be read as a picture.`);
    setTick((t) => t + 1);
    edit((d) => patchLayer<ImageLayer>(d, layerId, { src: { path, hash: l.hash }, natural: { w: l.width, h: l.height }, name: base(path).replace(/\.[^.]+$/, '') }));
  };
  const importFile = async (file: File, role: 'picture' | 'template') => {
    setBusy(true);
    setError(null);
    try {
      let bytes: Uint8Array = await readFileBytes(file);
      let fname = file.name;
      if (role === 'template' && (/\.pdf$/i.test(fname) || file.type === 'application/pdf')) {
        const r = await deps.pdf(bytes);
        bytes = r.png;
        fname = fname.replace(/\.pdf$/i, '') + '.png';
        if (r.pages > 1) setNotes((n) => [...n, 'That PDF has more than one page. Page one is used.']);
      }
      const r = await coverApi().importPicture({ projectId, name: fname, bytes, role });
      const l = await pics.load(r.path);
      if (!l) throw new Error('The picture was saved but could not be read back.');
      setTick((t) => t + 1);
      if (role === 'picture') {
        setExtra((e) => [...e, { fileId: '', path: r.path, version: 1 }]);
        addAndSelect(newImage({ path: r.path, hash: r.hash }, { w: r.width, h: r.height }, designRef.current.canvas, base(r.path).replace(/\.[^.]+$/, '')));
      } else {
        const k = Math.min(1, MAX_SIDE / Math.max(r.width, r.height));
        const px = await deps.pixels(URL.createObjectURL(new Blob([bytes as BlobPart]))).catch(() => null);
        const read = px && readSpine(px.data, px.width, px.height);
        const e = designRef.current.edition;
        const sized = e ? spineFractions({ kind: e.binding ?? 'paperback', trim: e.trim, paper: e.paper, pages: e.pages }) : null;
        const lines = read ?? sized ?? { back: 0.46, front: 0.54 };
        edit((d) => ({ ...d, canvas: { w: Math.round(r.width * k), h: Math.round(r.height * k) }, template: { src: { path: r.path, hash: r.hash }, opacity: 0.35, hidden: false, ...lines } }));
        setMarking(true);
        setStatus(
          read ? `Template laid over the cover, and its spine found: ${(((read.front - read.back) * r.width * k) / WRAP_DPI).toFixed(3)} in. Drag either line if it is wrong.`
          : sized ? 'Template laid over the cover. Its spine could not be read, so the lines are where the book’s numbers put them: check them against the template.'
          : 'Template laid over the cover. Its spine could not be read: drag the two lines to the edges of the spine.'
        );
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  // ---- the pointer -------------------------------------------------------------------------------------------------------------

  const frac = (e: { clientX: number; clientY: number }): { x: number; y: number } | null => {
    const r = (dragRef.current && dragRect.current) || stageRef.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return null;
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const capture = (e: React.PointerEvent) => { dragRect.current = stageRef.current?.getBoundingClientRect() ?? null; try { stageRef.current?.setPointerCapture?.(e.pointerId); } catch { /* a pointer that is already gone */ } };
  const reach = 10 / Math.max(scale, 0.01);
  const edge = EDGE / Math.max(scale, 0.01);
  const angleAt = (f: Frame, c: { w: number; h: number }, p: { x: number; y: number }) => (Math.atan2(p.y * c.h - (f.y + f.h / 2) * c.h, p.x * c.w - (f.x + f.w / 2) * c.w) * 180) / Math.PI;
  /**
   * What a press at a point would move: the layer on top, or what is already picked when that lies under something larger (it was picked in the
   * list, or through a gap, and could not be moved otherwise).
   */
  const under = (d: Design, p: { x: number; y: number }) => {
    const hit = hitTest(d, p.x, p.y, 4 / Math.max(scale, 0.01));
    const mine = selRef.current.flatMap((id) => { const l = layerOf(d, id); return l && !l.locked && !l.hidden && inFrame(l.frame, d.canvas, p.x, p.y) ? [l] : []; });
    const area = (l: Layer) => l.frame.w * l.frame.h;
    const keep = !!hit && !selRef.current.includes(hit.id) && mine.some((l) => area(l) <= area(hit));
    return { hit, keep };
  };
  const setFrames = (d: Design, m: Map<string, Frame>) => [...m].reduce((acc, [id, f]) => setFrame(acc, id, f), d);

  const onDown = (e: React.PointerEvent) => {
    const p = frac(e);
    if (!p || e.button !== 0) return;
    const d = designRef.current;
    stageRef.current?.focus();
    if (marking && d.template && d.template.back !== null && d.template.front !== null) {
      const near = (v: number) => Math.abs(p.x - v) < 0.012;
      if (near(d.template.back)) { dragRef.current = { kind: 'region', which: 'back' }; capture(e); return; }
      if (near(d.template.front)) { dragRef.current = { kind: 'region', which: 'front' }; capture(e); return; }
    }
    const cur = selRef.current.length === 1 ? layerOf(d, selRef.current[0]!) : undefined;
    if (cur && !cur.locked && !cur.hidden) {
      const hd = handleAt(cur.frame, d.canvas, p.x, p.y, reach, edge);
      if (hd === 'rotate') { dragRef.current = { kind: 'rotate', id: cur.id, orig: cur.frame, from: angleAt(cur.frame, d.canvas, p) }; capture(e); return; }
      if (hd) {
        const at = toLocal(cur.frame, d.canvas, p.x, p.y);
        const k = HANDLES.find((x) => x.id === hd)!;
        dragRef.current = { kind: 'resize', handle: hd, id: cur.id, orig: cur.frame, size: cur.type === 'text' ? cur.size : null, off: { u: k.u - at.u, v: k.v - at.v } };
        capture(e);
        return;
      }
    }
    const { hit, keep } = under(d, p);
    if (hit) {
      let ids: string[];
      if (e.shiftKey) ids = selRef.current.includes(hit.id) ? selRef.current.filter((x) => x !== hit.id) : [...selRef.current, hit.id];
      else ids = keep || selRef.current.includes(hit.id) ? selRef.current : [hit.id];
      setSel(ids);
      const orig = new Map(ids.flatMap((id) => { const l = layerOf(d, id); return l && !l.locked ? [[id, l.frame] as const] : []; }));
      dragRef.current = { kind: 'move', start: p, ids: [...orig.keys()], orig, moved: false, under: keep && !e.shiftKey ? hit.id : null };
    } else {
      if (cur?.locked && inFrame(cur.frame, d.canvas, p.x, p.y)) setStatus(`${cur.name} is locked. Unlock it in the list of layers to move or resize it.`);
      if (!e.shiftKey) setSel([]);
      dragRef.current = { kind: 'marquee', start: p, add: e.shiftKey };
    }
    capture(e);
  };

  const onMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const p = frac(e);
    if (!p) return;
    const d = designRef.current;
    if (!drag) {
      // the pointer shows what a press here would do
      const cur = selRef.current.length === 1 ? layerOf(d, selRef.current[0]!) : undefined;
      const hd = cur && !cur.locked && !cur.hidden ? handleAt(cur.frame, d.canvas, p.x, p.y, reach, edge) : null;
      if (padRef.current) padRef.current.style.cursor = hd ? CURSOR[hd] : hitTest(d, p.x, p.y, 4 / Math.max(scale, 0.01)) ? 'move' : 'default';
      return;
    }
    if (drag.kind === 'move') {
      if (!drag.moved && Math.abs(p.x - drag.start.x) + Math.abs(p.y - drag.start.y) < 0.002) return;
      drag.moved = true;
      const u = unionFrame(drag.ids.map((id) => layerOf(d, id)!).filter(Boolean).map((l) => ({ ...l, frame: drag.orig.get(l.id)! })));
      if (!u) return;
      const moved = { ...u, x: u.x + (p.x - drag.start.x), y: u.y + (p.y - drag.start.y) };
      const s = e.altKey ? { frame: moved, hits: [] as SnapLine[] } : snapAll(moved, d, drag.ids);
      setHits(s.hits);
      const dx = s.frame.x - u.x;
      const dy = s.frame.y - u.y;
      edit((dd) => setFrames(dd, new Map([...drag.orig].map(([id, f]) => [id, { ...f, x: round(f.x + dx), y: round(f.y + dy) }]))), 'drag');
    } else if (drag.kind === 'resize') {
      const l = layerOf(d, drag.id);
      if (!l) return;
      const o = drag.orig;
      const at = toLocal(o, d.canvas, p.x, p.y);
      const u = at.u + drag.off.u;
      const v = at.v + drag.off.v;
      let left = o.x, top = o.y, right = o.x + o.w, bottom = o.y + o.h;
      if (drag.handle.includes('w')) left = o.x + u * o.w;
      if (drag.handle.includes('e')) right = o.x + u * o.w;
      if (drag.handle.includes('n')) top = o.y + v * o.h;
      if (drag.handle.includes('s')) bottom = o.y + v * o.h;
      const minW = Math.min(0.01, o.w);
      const minH = Math.min(0.01, o.h);
      // an edge stops at the one opposite: only the edge being dragged gives way
      if (drag.handle.includes('w')) left = Math.min(left, right - minW); else right = Math.max(right, left + minW);
      if (drag.handle.includes('n')) top = Math.min(top, bottom - minH); else bottom = Math.max(bottom, top + minH);
      const raw: Frame = { ...o, x: left, y: top, w: right - left, h: bottom - top };
      const lines = e.altKey ? [] : linesFor(d, [drag.id], undefined, d.layers.find((l) => l.id === drag.id)?.frame);
      if (l.type === 'text' && drag.size !== null) {
        const side = drag.handle === 'e' || drag.handle === 'w';
        if (side) {
          const s = snapResize(raw, drag.handle, lines, SNAP_AT);
          setHits(s.hits);
          edit((dd) => setFrame(dd, l.id, { x: round(s.frame.x), w: round(s.frame.w) }), 'resize');
        } else {
          // the corners and the top and bottom handles scale the type; its size lands on the scale when close
          const factor = drag.handle.length === 2 ? raw.w / o.w : raw.h / o.h;
          let size = clamp(drag.size * factor, 0.012, 0.3);
          const near = nearestScale(size);
          if (Math.abs(size / near.size - 1) < 0.06) size = near.size;
          const w = clamp(o.w * (size / drag.size), 0.05, 1.5);
          const x = drag.handle.includes('w') ? o.x + o.w - w : o.x;
          setHits([]);
          edit((dd) => setFrame(patchLayer(dd, l.id, { size } as never), l.id, { x: round(x), w: round(w) }), 'resize');
        }
        return;
      }
      const keep = (l.type === 'image' || (l.type === 'shape' && l.shape === 'symbol')) !== e.shiftKey;
      const ratio = keep && drag.handle.length === 2 ? o.w / o.h : undefined;
      const s = snapResize(raw, drag.handle, lines, SNAP_AT, ratio);
      setHits(s.hits);
      edit((dd) => setFrame(dd, l.id, { x: round(s.frame.x), y: round(s.frame.y), w: round(s.frame.w), h: round(s.frame.h) }), 'resize');
    } else if (drag.kind === 'rotate') {
      const o = drag.orig;
      const deg = o.rot + angleAt(o, d.canvas, p) - drag.from;
      edit((dd) => setFrame(dd, drag.id, { rot: e.altKey ? Math.round(deg) : snapAngle(deg) }), 'rotate');
    } else if (drag.kind === 'marquee') {
      setMarquee({ x: Math.min(p.x, drag.start.x), y: Math.min(p.y, drag.start.y), w: Math.abs(p.x - drag.start.x), h: Math.abs(p.y - drag.start.y) });
    } else if (drag.kind === 'region') {
      const t = d.template;
      if (!t || t.back === null || t.front === null) return;
      const at = round(clamp(p.x, 0.02, 0.98));
      edit((dd) => ({ ...dd, template: { ...dd.template!, ...(drag.which === 'back' ? { back: Math.min(at, (dd.template!.front ?? 1) - 0.01) } : { front: Math.max(at, (dd.template!.back ?? 0) + 0.01) }) } }), 'region');
    }
  };

  const onUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    dragRect.current = null;
    setHits([]);
    if (drag?.kind === 'move' && !drag.moved && drag.under) setSel([drag.under]);
    if (drag?.kind === 'marquee' && marquee) {
      const found = inRect(designRef.current, marquee).map((l) => l.id);
      setSel((s) => (drag.add ? [...new Set([...s, ...found])] : found));
    }
    setMarquee(null);
    done();
  };

  // ---- the right-click menu ----------------------------------------------------------------------------------------------------

  const [menu, setMenu] = useState<{ x: number; y: number; stack: Layer[] } | null>(null);
  const clip = () => { try { return localStorage.getItem(CLIP_KEY); } catch { return null; } };
  const copy = (ids: string[]) => { if (ids.length) { try { localStorage.setItem(CLIP_KEY, copyText(designRef.current, ids)); } catch { setError('That is too much to copy.'); } } };
  const drop = (ids: string[]) => { edit((d) => removeLayers(d, ids)); setSel([]); };
  const pasteIn = () => { const r = paste(designRef.current, clip()); if (r.ids.length) { edit(() => r.design); setSel(r.ids); } };
  const copies = (ids: string[]) => {
    let next = designRef.current;
    const made: string[] = [];
    for (const id of ids) { const r = duplicate(next, id); next = r.design; if (r.id) made.push(r.id); }
    edit(() => next);
    setSel(made);
  };
  const order = (ids: string[], step: 1 | -1 | 'front' | 'back') => edit((d) => {
    // keep their order among themselves
    const inOrder = d.layers.filter((l) => ids.includes(l.id)).map((l) => l.id);
    return (step === 1 || step === 'back' ? [...inOrder].reverse() : inOrder).reduce((acc, id) => reorder(acc, id, step), d);
  });
  const style = useRef<Record<string, unknown> | null>(null);
  const pasteStyle = (ids: string[]) => edit((d) => ids.reduce((acc, id) => { const l = acc.layers.find((x) => x.id === id); return l && style.current ? patchLayer(acc, id, stylePatch(l, style.current)) : acc; }, d));
  const rename = async (id: string) => {
    const l = designRef.current.layers.find((x) => x.id === id);
    if (!l) return;
    const name = await askName({ title: 'Rename', label: 'Name', value: l.name, action: 'Rename' });
    if (name?.trim()) edit((d) => patchLayer(d, id, { name: name.trim() }));
  };
  const openMenu = (ids: string[], x: number, y: number, stack: Layer[] = []) => { setSel(ids); setMenu({ x, y, stack }); };
  const onContext = (e: React.MouseEvent) => {
    e.preventDefault();
    const d = designRef.current;
    const p = frac(e as unknown as React.PointerEvent);
    if (!p) return;
    const stack = [...d.layers].reverse().filter((l) => !l.hidden && inFrame(l.frame, d.canvas, p.x, p.y));
    const hit = under(d, p).hit ?? stack[0] ?? null;
    openMenu(hit ? (selRef.current.includes(hit.id) ? selRef.current : [hit.id]) : [], e.clientX, e.clientY, stack);
  };
  const addInput = useRef<HTMLInputElement | null>(null);
  const colourInput = useRef<HTMLInputElement | null>(null);
  const fill = (ids: string[], where: 'cover' | 'back' | 'spine' | 'front') => edit((dd) => {
    const wrap = where === 'cover' ? null : wrapParts(dd);
    const p = wrap?.parts.find((x) => x.name === where);
    // a part's own edge of the cover is filled out into the bleed
    const x0 = !p ? 0 : p.name === 'back' ? 0 : p.x0;
    const x1 = !p ? 1 : p.name === 'front' ? 1 : p.x1;
    return ids.reduce((acc, id) => setFrame(acc, id, { x: round(x0), y: 0, w: round(x1 - x0), h: 1, rot: 0 }), dd);
  });
  const menuEntries = (): MenuEntry[] => {
    const d = designRef.current;
    const ids = selRef.current;
    const nothing = clip() === null;
    if (!ids.length)
      return [
        { label: 'Paste', keys: 'Ctrl+V', disabled: nothing, why: 'Nothing copied', onPick: pasteIn },
        { label: 'Add words', onPick: () => addText(false) },
        { label: 'Add a picture…', onPick: () => addInput.current?.click() },
        { label: 'Select all', keys: 'Ctrl+A', disabled: !d.layers.length, onPick: () => setSel(d.layers.map((l) => l.id)) },
        { gap: true, label: safe ? 'Hide the safe margin' : 'Show the safe margin', onPick: () => setSafe(!safe) }
      ];
    const chosen = d.layers.filter((l) => ids.includes(l.id));
    const locked = chosen.every((l) => l.locked);
    const hidden = chosen.every((l) => l.hidden);
    const patchAll = (patch: { locked?: boolean; hidden?: boolean }) => edit((dd) => ids.reduce((acc, id) => patchLayer(acc, id, patch), dd));
    const out: MenuEntry[] = [
      { label: 'Cut', keys: 'Ctrl+X', onPick: () => (copy(ids), drop(ids)) },
      { label: 'Copy', keys: 'Ctrl+C', onPick: () => copy(ids) },
      { label: 'Paste', keys: 'Ctrl+V', disabled: nothing, why: 'Nothing copied', onPick: pasteIn },
      { label: 'Duplicate', keys: 'Ctrl+D', onPick: () => copies(ids) },
      { label: 'Delete', keys: 'Delete', onPick: () => drop(ids) },
      { gap: true, label: 'Bring to front', onPick: () => order(ids, 'front') },
      { label: 'Bring forward', keys: 'Ctrl+]', onPick: () => order(ids, 1) },
      { label: 'Send backward', keys: 'Ctrl+[', onPick: () => order(ids, -1) },
      { label: 'Send to back', onPick: () => order(ids, 'back') },
      { gap: true, label: 'Fill the cover', disabled: locked, why: 'Locked', onPick: () => fill(ids, 'cover') },
      ...(wrapParts(d)?.parts.map((p) => ({ label: `Fill the ${p.name}`, disabled: locked, why: 'Locked', onPick: () => fill(ids, p.name) })) ?? []),
      { label: 'Centre across', disabled: locked, why: 'Locked', onPick: () => edit((dd) => centreIn(dd, ids, 'x')) },
      { label: 'Centre up and down', disabled: locked, onPick: () => edit((dd) => centreIn(dd, ids, 'y')) },
      ...(wrapParts(d)?.parts.map((p) => ({ label: `Centre on the ${p.name}`, disabled: locked, onPick: () => edit((dd) => centreIn(centreIn(dd, ids, 'x', p.name), ids, 'y', p.name)) })) ?? [])
    ];
    if (ids.length > 1)
      out.push(
        { gap: true, label: 'Align left', onPick: () => edit((dd) => align(dd, ids, 'left', 'selection')) },
        { label: 'Align centres', onPick: () => edit((dd) => align(dd, ids, 'centre', 'selection')) },
        { label: 'Space evenly across', disabled: ids.length < 3, why: 'Needs three', onPick: () => edit((dd) => distribute(dd, ids, 'x')) },
        { label: 'Space evenly down', disabled: ids.length < 3, why: 'Needs three', onPick: () => edit((dd) => distribute(dd, ids, 'y')) },
        { label: 'Stack', onPick: () => edit((dd) => stack(dd, ids)) },
        { label: 'Match width', onPick: () => edit((dd) => matchSize(dd, ids, 'width')) }
      );
    const only = chosen.length === 1 ? chosen[0]! : null;
    out.push(
      { gap: true, label: 'Copy style', disabled: !only, why: 'Pick one', onPick: () => void (style.current = styleOf(only!)) },
      { label: 'Paste style', disabled: !style.current || locked, why: locked ? 'Locked' : 'Copy a style first', onPick: () => pasteStyle(ids) },
      { label: 'Rename…', keys: 'F2', disabled: !only, onPick: () => void rename(only!.id) }
    );
    if (only?.type === 'text')
      out.unshift(
        { label: 'Edit words', disabled: locked, why: 'Locked', onPick: () => (setSel([only.id]), setTimeout(() => textRef.current?.focus(), 0)) },
        { label: 'Darken behind this text', disabled: locked, why: 'Locked', onPick: () => edit((dd) => addScrim(dd, only.id).design) }
      );
    if (only?.type === 'shape') out.unshift({ label: 'Change colour…', disabled: locked, why: 'Locked', onPick: () => { swapTarget.current = only.id; colourInput.current?.click(); } });
    if (only?.type === 'image')
      out.push(
        { gap: true, label: 'Swap picture…', disabled: locked, onPick: () => (swapTarget.current = only.id, swapInput.current?.click()) },
        { label: 'Fit inside', disabled: locked || only.fit === 'contain', onPick: () => edit((dd) => patchLayer(dd, only.id, { fit: 'contain' } as Partial<Layer>)) },
        { label: 'Fill and crop', disabled: locked || only.fit === 'cover', onPick: () => edit((dd) => patchLayer(dd, only.id, { fit: 'cover' } as Partial<Layer>)) },
        { label: 'Flip', disabled: locked, onPick: () => edit((dd) => patchLayer(dd, only.id, { flipX: !only.flipX } as Partial<Layer>)) }
      );
    out.push({ gap: true, label: locked ? 'Unlock' : 'Lock', onPick: () => patchAll({ locked: !locked }) }, { label: hidden ? 'Show' : 'Hide', onPick: () => patchAll({ hidden: !hidden }) });
    // anything under the pointer, so an item beneath another can be reached
    const beneath = menu!.stack.filter((l) => !ids.includes(l.id));
    out.push(...beneath.map((l, i) => ({ gap: i === 0, label: `Select ${l.name}${l.locked ? ' (locked)' : ''}`, onPick: () => setSel([l.id]) })));
    return out;
  };

  /** A picture copied in another program is brought in as a new layer. */
  const onPasteOutside = (e: React.ClipboardEvent) => {
    if (/^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return;
    const file = [...e.clipboardData.files].find((f) => /^image\//.test(f.type));
    if (!file) return;
    e.preventDefault();
    void importFile(new File([file], `Pasted ${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.${file.type.split('/')[1]!.replace('+xml', '')}`, { type: file.type }), 'picture');
  };
  const swapInput = useRef<HTMLInputElement | null>(null);
  const swapTarget = useRef('');
  /** Another picture in the same place: the frame, fit and effects stay. */
  const swapPicture = async (file: File) => {
    setError(null);
    try {
      const r = await coverApi().importPicture({ projectId, name: file.name, bytes: await readFileBytes(file), role: 'picture' });
      setExtra((x) => [...x, { fileId: '', path: r.path, version: 1 }]);
      await replacePicture(swapTarget.current, r.path);
    } catch (e) {
      setError(message(e));
    }
  };
  const onKey = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); setH((c) => (e.shiftKey ? redo(c) : undo(c))); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); setH((c) => redo(c)); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); return; }
    if (mod && e.key.toLowerCase() === 'c' && sel.length) { e.preventDefault(); copy(sel); return; }
    if (mod && e.key.toLowerCase() === 'x' && sel.length) { e.preventDefault(); copy(sel); drop(sel); return; }
    // with nothing of the cover's own copied, Ctrl+V is left to the system, so a picture from another program arrives as a paste
    if (mod && e.key.toLowerCase() === 'v') { if (clip() !== null) { e.preventDefault(); pasteIn(); } return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); setSel(designRef.current.layers.map((l) => l.id)); return; }
    if (mod && (e.key === ']' || e.key === '[') && sel.length) { e.preventDefault(); order(sel, e.key === ']' ? 1 : -1); return; }
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const r = stageRef.current!.getBoundingClientRect(); openMenu(sel, r.left + 20, r.top + 20); return; }
    if (e.key === 'F2' && one) { e.preventDefault(); void rename(one.id); return; }
    if (mod && e.key.toLowerCase() === 'd' && one) { e.preventDefault(); const r = duplicate(designRef.current, one.id); if (r.id) { edit(() => r.design); setSel([r.id]); } return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) { e.preventDefault(); edit((d) => removeLayers(d, sel)); setSel([]); return; }
    if (e.key === 'Escape') { setSel([]); return; }
    const step = e.shiftKey ? 0.01 : 0.002;
    const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (mv[e.key] && sel.length) {
      e.preventDefault();
      const [dx, dy] = mv[e.key]!;
      edit((d) => setFrames(d, new Map(sel.flatMap((id) => { const l = layerOf(d, id); return l && !l.locked ? [[id, { ...l.frame, x: round(l.frame.x + dx), y: round(l.frame.y + dy) }] as const] : []; }))), 'nudge');
    }
  };

  // ---- saving ------------------------------------------------------------------------------------------------------------------

  async function save() {
    if (busy || !may.write) return;
    const cur = designRef.current;
    if (!designPath && !name.trim()) { setError('Give the cover a name first.'); return; }
    setBusy(true);
    setError(null);
    setStatus('Saving…');
    try {
      await fonts.ensure(fontsUsed(cur));
      // a design remembers the version of each picture it was saved with
      const withHashes: Design = { ...cur, layers: cur.layers.map((l) => (l.type === 'image' ? { ...l, src: { path: l.src.path, hash: pics.get(l.src.path)?.hash ?? l.src.hash } } : l)) };
      const { image, front } = await deps.render(withHashes, pics, fonts, measure);
      const r = await coverApi().save({ projectId, name: name.trim() || 'Cover', designPath, design: serialize(withHashes), image, front });
      saved.current = withHashes;
      setH((c) => ({ ...c, present: withHashes, key: null }));
      saved.current = withHashes;
      clearDraft(key);
      setDesignPath(r.designPath);
      setDidSave(true);
      setNotes([]);
      setStatus(`Saved as version ${r.version}. The cover is on the Art page${r.version === 1 ? ' as a draft, waiting for someone to approve it' : ''}.`);
    } catch (e) {
      setError(message(e));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  const close = () => (dirty ? setClosing(true) : onClose(didSave));

  // ---- the page ----------------------------------------------------------------------------------------------------------------

  const t = design.template;
  const canvasKind = design.kind === 'paperback' ? 'Paperback wrap' : 'eBook cover';
  const alignHow = (how: AlignHow) =>
    edit((d) => {
      const wrap = wrapParts(d);
      const part = wrap?.parts.find((p) => p.name === alignTo);
      if (part) return align(d, sel, how, { x0: part.x0, y0: wrap!.y0, x1: part.x1, y1: wrap!.y1 });
      return align(d, sel, how, sel.length > 1 && alignTo === 'selection' ? 'selection' : 'canvas');
    });
  const stackOrder = [...design.layers].reverse();

  if (loading) return <p className="muted">Opening the design…</p>;

  return (
    <div className="cv" aria-label="Cover Designer">
      <header className="cv-top">
        <button type="button" className="link" onClick={close}>← Back to Art</button>
        <span className="chip">{canvasKind}</span>
        <span className="chip" title="The project">{projectName}</span>
        {!designPath ? (
          <input className="cv-name" aria-label="Cover name" placeholder="Name this cover" value={name} onChange={(e) => setName(e.target.value)} />
        ) : (
          <strong className="cv-title" title={designPath}>{base(designPath).replace(/\.cadrel-cover\.json$/, '')}</strong>
        )}
        <span className="cv-spacer" />
        <button type="button" onClick={() => setH((c) => undo(c))} disabled={!canUndo(h)} aria-label="Undo">Undo</button>
        <button type="button" onClick={() => setH((c) => redo(c))} disabled={!canRedo(h)} aria-label="Redo">Redo</button>
        <label className="cv-check"><input type="checkbox" checked={safe} onChange={(e) => setSafe(e.target.checked)} /> Safe margin</label>
        <button type="button" className="primary" onClick={() => void save()} disabled={busy || !may.write || (!!designPath && !dirty)}>{busy ? 'Saving…' : designPath && !dirty ? 'Saved' : 'Save'}</button>
      </header>
      {!may.write && <Message tone="warn" role="status">You can look at this design but your role does not let you change it.</Message>}
      {error && <Message tone="error" role="alert">{error}</Message>}
      {status && !error && <Message tone="info" role="status">{status}</Message>}
      {notes.map((n) => <Message tone="warn" key={n} role="status">{n}</Message>)}
      {closing && (
        <Message tone="warn" role="alertdialog" aria-label="Unsaved changes">
          This design has changes that are not saved.
          <button type="button" onClick={() => { clearDraft(key); onClose(didSave); }}>Leave without saving</button>
          <button type="button" onClick={() => setClosing(false)}>Keep working</button>
        </Message>
      )}

      <div className="cv-body">
        <nav className="cv-left" aria-label="Add to the cover">
          <Tabs className="cv-tabs" label="Cover tools" active="on" items={([['add', 'Add'], ['library', 'Library'], ['title', 'Title block'], ['cover', design.kind === 'paperback' ? 'Wrap' : 'Cover']] as const).map(([id, label]) => ({ id, label }))} value={tab} onChange={setTab} />
          {tab === 'add' && (
            <div className="cv-panel">
              <h4>Words</h4>
              <div className="cv-seg"><button type="button" onClick={() => addText(true)}>Add a title</button><button type="button" onClick={() => addText(false)}>Add text</button><button type="button" onClick={addBlurb}>Add a blurb</button></div>
              <h4>Shapes</h4>
              <div className="cv-seg">{([['rect', 'Box'], ['ellipse', 'Oval'], ['line', 'Line'], ['ring', 'Ring']] as const).map(([k, n]) => <button key={k} type="button" onClick={() => addShape(k)}>{n}</button>)}</div>
              <h4>Pictures</h4>
              <input ref={swapInput} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" aria-label="Swap the picture" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void swapPicture(f); }} />
              <label className="cv-file">
                Add a picture from your computer…
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" aria-label="Add a picture from your computer" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f, 'picture'); }} />
              </label>
              {pictures.length > 0 && (
                <label className="cv-field cv-block">
                  <span>or one already in this project</span>
                  <select aria-label="Picture from the project" value="" onChange={(e) => e.target.value && void addPicture(e.target.value)}>
                    <option value="">Choose…</option>
                    {pictures.map((p) => <option key={p.path} value={p.path}>{base(p.path)}</option>)}
                  </select>
                </label>
              )}
              <p className="muted small">New pictures are kept in this project's files, so their licence and history stay with them.</p>
            </div>
          )}
          {tab === 'library' && (
            <div className="cv-panel">
              <div className="cv-seg cv-wrap" role="group" aria-label="Library groups">
                {(Object.keys(GROUP_NAME) as LibraryGroup[]).map((g) => <button key={g} type="button" aria-pressed={libGroup === g} className={libGroup === g ? 'on' : ''} onClick={() => setLibGroup(g)}>{GROUP_NAME[g]}</button>)}
              </div>
              <div className="cv-library" aria-label={GROUP_NAME[libGroup]}>
                {LIBRARY.filter((i) => i.group === libGroup).map((i) => (
                  <button key={i.id} type="button" className="cv-lib" title={`Add ${i.name}`} aria-label={`Add ${i.name}`} onClick={() => addSymbol(i.id)}>
                    <svg viewBox={`0 0 ${i.vb.w} ${i.vb.h}`} aria-hidden="true"><path d={i.d} fill="currentColor" fillRule={i.evenodd ? 'evenodd' : 'nonzero'} /></svg>
                    <span>{i.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {tab === 'title' && (
            <div className="cv-panel">
              <p className="muted small">Lays out a title, its lines and the author's name as real text you can edit afterwards. Doing it again replaces the last block.</p>
              <label className="cv-field cv-block"><span>Title</span><input aria-label="Block title" value={block.title} onChange={(e) => setBlock({ ...block, title: e.target.value })} /></label>
              <label className="cv-field cv-block"><span>Line under it</span><input aria-label="Block subtitle" value={block.subtitle} onChange={(e) => setBlock({ ...block, subtitle: e.target.value })} /></label>
              <label className="cv-field cv-block"><span>Series</span><input aria-label="Block series" value={block.series} onChange={(e) => setBlock({ ...block, series: e.target.value })} /></label>
              <label className="cv-field cv-block"><span>Author</span><input aria-label="Block author" value={block.author} onChange={(e) => setBlock({ ...block, author: e.target.value })} /></label>
              <div className="cv-seg" role="group" aria-label="Where the title goes">{LAYOUTS.map((l) => <button key={l.id} type="button" aria-pressed={block.layout === l.id} className={block.layout === l.id ? 'on' : ''} onClick={() => setBlock({ ...block, layout: l.id })}>{l.name}</button>)}</div>
              <label className="cv-field cv-block"><span>Fonts</span>
                <select aria-label="Font pairing" value={block.pairing} onChange={(e) => setBlock({ ...block, pairing: e.target.value })}>{PAIRINGS.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.title.font} + {p.byline.font}</option>)}</select>
              </label>
              <button type="button" className="primary" disabled={!block.title.trim() || !block.author.trim()} onClick={async () => {
                const p = PAIRINGS.find((x) => x.id === block.pairing)!;
                await fonts.ensure([p.title.font, p.byline.font]);
                setTick((x) => x + 1);
                const r = titleBlock(designRef.current, block.layout, block.pairing, { title: block.title.trim(), subtitle: block.subtitle, series: block.series, author: block.author.trim() }, measure);
                edit(() => r.design);
                setSel(r.ids);
              }}>Lay out the title block</button>
            </div>
          )}
          {tab === 'cover' && (
            <div className="cv-panel">
              <PaintEditor label="Background" paint={design.background} palette={palette} onChange={(p: Paint, k) => edit((d) => ({ ...d, background: p }), `bg-${k}`)} />
              {design.kind === 'ebook' && stores.length > 0 && (
                <section className="cv-section" aria-label="Store size">
                  <h4>Size for the store</h4>
                  {stores.map((c) => {
                    const s = storeSize(c);
                    return s && <button key={c} type="button" aria-pressed={design.canvas.w === s.width && design.canvas.h === s.height} onClick={() => edit((d) => ({ ...d, canvas: { w: s.width, h: s.height } }))}>{PACKS[PACK_FOR_CHANNEL[c]!]!.title} ({s.width} × {s.height})</button>;
                  })}
                </section>
              )}
              {design.kind === 'paperback' && (
                <section className="cv-section" aria-label="Print edition">
                  <h4>Size from the book</h4>
                  {verdict?.stale && (
                    <Message tone="warn" role="alert" aria-label="This cover no longer fits the book">
                      <strong>This cover no longer fits the book.</strong>
                      <ul>{verdict.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                      <p>The book is now {verdict.edition.pages} pages{spineInches(verdict.edition.pages ?? 0, verdict.edition.paper) !== null ? `, spine ${spineInches(verdict.edition.pages ?? 0, verdict.edition.paper)!.toFixed(3)} in` : ''}.</p>
                      <button type="button" onClick={() => useEdition(verdict.edition)}>Update the wrap</button>
                      <p className="muted small">The back, spine and front move as three parts, so nothing on them is stretched.</p>
                    </Message>
                  )}
                  {editionsError && <Message tone="warn" role="alert">The book sizes could not be read: {editionsError}. <button type="button" onClick={() => void refresh()}>Try again</button></Message>}
                  {disagrees && <Message tone="warn" role="alert">{disagrees}</Message>}
                  {laying && (
                    <Message tone="info" role="status">
                      {laying} <progress aria-label="Laying out" /> <button type="button" onClick={() => void window.cadrel.cover.cancelLayOut()}>Cancel</button>
                    </Message>
                  )}
                  {own.some((b) => b.editions.length) ? (
                    <ul className="cv-editions">
                      {own.flatMap((b) => b.editions.map((ed) => {
                        const have = editions.find((s) => s.bookKey === b.bookKey && s.editionId === ed.editionId);
                        const current = !!have?.pages && have.madeAt >= b.changedAt;
                        return (
                          <li key={`${b.bookKey}|${ed.editionId}`}>
                            <span>{b.title} · {ed.name || ed.kind} · {have?.pages ? `${have.pages} pages${current ? '' : ' before its last change'}` : 'not laid out yet'}, {ed.trim}, {ed.paper}</span>{' '}
                            <button type="button" disabled={!!laying} aria-label={`Size the wrap for ${b.title}, ${ed.name || ed.kind}`} onClick={() => void sizeFrom(b, ed.editionId, ed.name || ed.kind)}>Use this size</button>
                          </li>
                        );
                      }))}
                    </ul>
                  ) : editions.length === 0 ? (
                    <p className="muted small">This book has no print editions yet: add one on the Format page. Or import the KDP template below.</p>
                  ) : (
                    <ul className="cv-editions">{[...others].sort((a, b) => Number(b.title === fields.title) - Number(a.title === fields.title)).map(editionRow)}</ul>
                  )}
                  {own.some((b) => b.editions.length) && others.length > 0 && (
                    <details><summary>View all ({others.length})</summary><ul className="cv-editions">{others.map(editionRow)}</ul></details>
                  )}
                  {design.edition && !verdict?.stale && <p className="muted small">Sized for {design.edition.name || 'the edition'}: {design.edition.pages} pages, {design.edition.trim}, {design.edition.paper}.{sizedFrom?.madeAt ? ` From the book as laid out ${formatDate(sizedFrom.madeAt)}.` : ''}</p>}
                  {drawn && others_.length > 0 && (
                    <label className="cv-field cv-block">
                      <span>Copy an eBook cover onto the front</span>
                      <select aria-label="Copy an eBook cover onto the front" value="" onChange={(e) => e.target.value && void copyEbook(e.target.value)}>
                        <option value="">Choose…</option>
                        {others_.map((x) => <option key={x.path} value={x.path}>{x.name}</option>)}
                      </select>
                    </label>
                  )}
                  {drawn && (
                    <>
                      <label className="cv-check"><input type="checkbox" checked={bookGuides.show} onChange={(e) => setBookGuides({ ...bookGuides, show: e.target.checked })} /> Trim, safe margins and barcode space</label>
                      <label className="cv-field"><span>Guide strength</span><input type="range" aria-label="Guide strength" min={0.1} max={1} step={0.05} value={bookGuides.strength} onChange={(e) => setBookGuides({ ...bookGuides, strength: Number(e.target.value) })} /><output>{Math.round(bookGuides.strength * 100)}%</output></label>
                    </>
                  )}
                </section>
              )}
              {design.kind === 'paperback' && (
                <section className="cv-section" aria-label="KDP template">
                  <h4>KDP template</h4>
                  <p className="muted small">Import the template KDP made for your book (PDF, PNG or JPG). It is laid over the cover as a faint guide: you cannot click it, and it is never in the saved picture.</p>
                  <label className="cv-file">
                    {t ? 'Replace the template…' : 'Import the KDP template…'}
                    <input type="file" accept="application/pdf,image/png,image/jpeg" aria-label="Import the KDP template" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f, 'template'); }} />
                  </label>
                  {t && (
                    <>
                      <label className="cv-field"><span>Template strength</span><input type="range" aria-label="Template strength" min={0.05} max={0.9} step={0.05} value={t.opacity} onChange={(e) => edit((d) => ({ ...d, template: { ...d.template!, opacity: Number(e.target.value) } }), 'tpl')} /><output>{Math.round(t.opacity * 100)}%</output></label>
                      <div className="cv-seg">
                        <button type="button" aria-pressed={t.hidden} className={t.hidden ? 'on' : ''} onClick={() => edit((d) => ({ ...d, template: { ...d.template!, hidden: !d.template!.hidden } }))}>{t.hidden ? 'Show template' : 'Hide template'}</button>
                        <button type="button" aria-pressed={marking} className={marking ? 'on' : ''} onClick={() => setMarking(!marking)}>{marking ? 'Done marking' : 'Mark the spine'}</button>
                      </div>
                      <p className="muted small">Back cover to {Math.round((t.back ?? 0) * 100)}%, spine to {Math.round((t.front ?? 0) * 100)}%, front cover after. {marking ? 'Drag the two lines on the cover.' : ''}</p>
                      {one && <button type="button" onClick={() => edit((d) => centreOnSpine(d, one.id))}>Centre the selected layer on the spine</button>}
                    </>
                  )}
                  {!t && <p className="muted small">Until a template is added this is a blank wrap, {design.canvas.w} × {design.canvas.h} px.</p>}
                </section>
              )}
              <p className="muted small">{canvasKind}, {design.canvas.w} × {design.canvas.h} px. {design.kind === 'ebook' ? 'KDP asks for at least 1,000 pixels on the long side and recommends 1,600 × 2,560.' : 'It is saved as a full wrap and, once the spine is marked, the front cover alone.'}</p>
            </div>
          )}
        </nav>

        <main className="cv-mid">
          {/* always here, so picking something does not push the cover down under the pointer */}
            <div className="cv-bar" role="toolbar" aria-label="Arrange">
              <select aria-label="Align to" disabled={sel.length < 2 && !wrapParts(design)} value={alignTo} onChange={(e) => setAlignTo(e.target.value as typeof alignTo)}><option value="selection">Align to each other</option><option value="canvas">Align to the cover</option>{wrapParts(design)?.parts.map((p) => <option key={p.name} value={p.name}>Align to the {p.name}</option>)}</select>
              {([['left', '⇤', 'Align left'], ['centre', '⇔', 'Centre across'], ['right', '⇥', 'Align right'], ['top', '⇡', 'Align top'], ['middle', '⇕', 'Centre up and down'], ['bottom', '⇣', 'Align bottom']] as const).map(([how, g, n]) => <button key={how} type="button" disabled={sel.length === 0} title={n} aria-label={n} onClick={() => alignHow(how)}>{g}</button>)}
              <button type="button" disabled={sel.length < 3} onClick={() => edit((d) => distribute(d, sel, 'x'))}>Space evenly across</button>
              <button type="button" disabled={sel.length < 3} onClick={() => edit((d) => distribute(d, sel, 'y'))}>Space evenly down</button>
              <button type="button" disabled={sel.length < 2} onClick={() => edit((d) => stack(d, sel))}>Stack</button>
              <button type="button" disabled={sel.length < 2} onClick={() => edit((d) => matchSize(d, sel, 'width'))}>Match width</button>
              <span className="cv-spacer" />
              <button type="button" onClick={() => { const r = duplicate(design, selected[0]!.id); if (r.id) { edit(() => r.design); setSel([r.id]); } }} disabled={sel.length !== 1}>Duplicate</button>
              <button type="button" onClick={() => { edit((d) => removeLayers(d, sel)); setSel([]); }} disabled={sel.length === 0}>Delete</button>
            </div>
          <div className="cv-work" ref={workRef}>
          <div className="cv-pad" ref={padRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onLostPointerCapture={onUp} onDragStart={(e) => e.preventDefault()} onContextMenu={onContext}>
          <div
            className="cv-stage"
            ref={stageRef}
            role="application"
            aria-label="Cover canvas"
            tabIndex={0}
            style={{ width: shownW, height: shownH }}
            onKeyDown={onKey}
            onPaste={onPasteOutside}
            onDoubleClick={() => one?.type === 'text' && textRef.current?.focus()}
          >
            <div className="cv-art" data-testid="cover-art" dangerouslySetInnerHTML={{ __html: svg }} />
            <svg className="cv-over" viewBox={`0 0 ${design.canvas.w} ${design.canvas.h}`} aria-hidden="true">
              {safe && <rect className="cv-safe" x={SAFE_MARGIN * design.canvas.w} y={SAFE_MARGIN * design.canvas.h} width={(1 - 2 * SAFE_MARGIN) * design.canvas.w} height={(1 - 2 * SAFE_MARGIN) * design.canvas.h} />}
              {drawn && bookGuides.show && (
                <g className="cv-book" style={{ opacity: bookGuides.strength }} fontSize={Math.round(design.canvas.h * 0.018)}>
                  <rect className="cv-trim" x={drawn.trim.x * design.canvas.w} y={drawn.trim.y * design.canvas.h} width={drawn.trim.w * design.canvas.w} height={drawn.trim.h * design.canvas.h} />
                  {drawn.parts.map((p) => (
                    <g key={p.name}>
                      <rect className="cv-part-safe" x={p.safe.x * design.canvas.w} y={p.safe.y * design.canvas.h} width={p.safe.w * design.canvas.w} height={p.safe.h * design.canvas.h} />
                      {[p.x0, p.x1].map((v) => <line key={v} x1={v * design.canvas.w} x2={v * design.canvas.w} y1={drawn.trim.y * design.canvas.h} y2={(drawn.trim.y + drawn.trim.h) * design.canvas.h} />)}
                      <text x={((p.x0 + p.x1) / 2) * design.canvas.w} y={(drawn.trim.y + 0.03) * design.canvas.h} textAnchor="middle">{p.name === 'back' ? 'Back' : p.name === 'spine' ? 'Spine' : 'Front'}</text>
                    </g>
                  ))}
                  <rect className="cv-barcode" x={drawn.barcode.x * design.canvas.w} y={drawn.barcode.y * design.canvas.h} width={drawn.barcode.w * design.canvas.w} height={drawn.barcode.h * design.canvas.h} />
                  <text x={(drawn.barcode.x + drawn.barcode.w / 2) * design.canvas.w} y={(drawn.barcode.y + drawn.barcode.h / 2) * design.canvas.h} textAnchor="middle">Barcode</text>
                </g>
              )}
              {t && !t.hidden && t.back !== null && t.front !== null && (
                <g className={marking ? 'cv-regions on' : 'cv-regions'}>
                  <rect x={t.back * design.canvas.w} y={0} width={(t.front - t.back) * design.canvas.w} height={design.canvas.h} className="cv-spine" />
                  {[t.back, t.front].map((v, i) => <line key={i} x1={v * design.canvas.w} x2={v * design.canvas.w} y1={0} y2={design.canvas.h} />)}
                </g>
              )}
              {hits.map((ln, i) => (ln.axis === 'x' ? <line key={i} className={`cv-hit ${ln.kind}`} x1={ln.at * design.canvas.w} x2={ln.at * design.canvas.w} y1={0} y2={design.canvas.h} /> : <line key={i} className={`cv-hit ${ln.kind}`} y1={ln.at * design.canvas.h} y2={ln.at * design.canvas.h} x1={0} x2={design.canvas.w} />))}
              {selected.map((l) => {
                const f = l.frame;
                const x = f.x * design.canvas.w, y = f.y * design.canvas.h, w = f.w * design.canvas.w, hh = f.h * design.canvas.h;
                const k = 1 / Math.max(scale, 0.01);
                const spots = selected.length === 1 && !l.locked && !l.hidden ? handleSpots(f, design.canvas, reach, edge) : [];
                const knob = spots.find((s) => s.id === 'rotate');
                const mid = { x: x + w / 2, y: y + hh / 2 };
                return (
                  <g key={l.id}>
                    <rect className="cv-sel" x={x} y={y} width={w} height={hh} strokeWidth={1.5 * k} transform={f.rot ? `rotate(${f.rot} ${mid.x} ${mid.y})` : undefined} />
                    {spots.map((s) => (s.id === 'rotate' ? null : <rect key={s.id} data-handle={s.id} className="cv-handle" x={s.x - 5 * k} y={s.y - 5 * k} width={10 * k} height={10 * k} strokeWidth={1.5 * k} transform={f.rot ? `rotate(${f.rot} ${s.x} ${s.y})` : undefined} />))}
                    {knob && <circle data-handle="rotate" className="cv-handle" cx={knob.x} cy={knob.y} r={6 * k} strokeWidth={1.5 * k} />}
                  </g>
                );
              })}
              {marquee && <rect className="cv-marquee" x={marquee.x * design.canvas.w} y={marquee.y * design.canvas.h} width={marquee.w * design.canvas.w} height={marquee.h * design.canvas.h} />}
            </svg>
          </div>
          </div>
          <div className="cv-thumbs" aria-label="How it looks small">
            {thumb ? [160, 80, 40].map((w) => <figure key={w}><img src={thumb} width={w} alt={`Cover at ${w} pixels wide`} /><figcaption>{w}px</figcaption></figure>) : <span className="muted small">Small sizes appear here once the picture is drawn.</span>}
          </div>
          </div>
        </main>

        <aside className="cv-right" aria-label="Layers and settings">
          <section className="cv-layers" aria-label="Layers">
            <h4>Layers</h4>
            {design.layers.length === 0 ? <p className="muted small">Nothing on the cover yet. Add a picture, some words or a shape.</p> : (
              <ul className="plain">
                {stackOrder.map((l) => (
                  <li key={l.id} className={sel.includes(l.id) ? 'on' : ''} onContextMenu={(e) => (e.preventDefault(), openMenu(sel.includes(l.id) ? sel : [l.id], e.clientX, e.clientY))}>
                    <button type="button" className="cv-pick" aria-pressed={sel.includes(l.id)} onClick={(e) => setSel(e.shiftKey ? (sel.includes(l.id) ? sel.filter((x) => x !== l.id) : [...sel, l.id]) : [l.id])}>
                      <span className="cv-kind" aria-hidden="true">{l.type === 'text' ? 'T' : l.type === 'image' ? '▣' : l.type === 'scrim' ? '◐' : '◆'}</span> {l.name}
                    </button>
                    <button type="button" className="cv-mini" aria-label={`${l.hidden ? 'Show' : 'Hide'} ${l.name}`} aria-pressed={l.hidden} onClick={() => edit((d) => patchLayer(d, l.id, { hidden: !l.hidden }))}>{l.hidden ? '◌' : '●'}</button>
                    <button type="button" className="cv-mini" aria-label={`${l.locked ? 'Unlock' : 'Lock'} ${l.name}`} aria-pressed={l.locked} onClick={() => edit((d) => patchLayer(d, l.id, { locked: !l.locked }))}>{l.locked ? '🔒' : '🔓'}</button>
                    <button type="button" className="cv-mini" aria-label={`Bring ${l.name} forward`} onClick={() => edit((d) => reorder(d, l.id, 1))}>↑</button>
                    <button type="button" className="cv-mini" aria-label={`Send ${l.name} back`} onClick={() => edit((d) => reorder(d, l.id, -1))}>↓</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {one ? (
            <Properties layer={one} env={{ d: design, edit, palette, system, pictures, onReplacePicture: (id, p) => void replacePicture(id, p), textRef }} />
          ) : sel.length > 1 ? (
            <p className="muted small">{sel.length} layers selected. Move them together, or use the arrange bar above the cover.</p>
          ) : (
            <p className="muted small">Click something on the cover to change it. Drag to move; the handles resize, and the dot above turns it. Lines appear when it lines up with the middle, a third, the margin or another layer; hold Alt to move freely.</p>
          )}
        </aside>
      </div>
      <input ref={addInput} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" aria-label="Add a picture from the menu" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importFile(file, 'picture'); }} />
      <input ref={colourInput} type="color" className="cv-offscreen" tabIndex={-1} aria-label="Change the colour" onChange={(e) => edit((d) => patchLayer(d, swapTarget.current, { fill: solid(e.target.value) } as Partial<Layer>), 'menu-colour')} />
      {menu && <LayerMenu x={menu.x} y={menu.y} entries={menuEntries()} onClose={() => setMenu(null)} />}
    </div>
  );
}
