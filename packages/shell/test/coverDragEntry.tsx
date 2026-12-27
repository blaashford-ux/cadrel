// What coverDrag.test.ts loads into a real Chromium page: the Cover Designer itself with the app's own styles, over a stand-in bridge.
import { createRoot, type Root } from 'react-dom/client';
import '../src/renderer/styles.css';
import { addLayer, newDesign, newImage, newShape, newText, serialize, setFrame, type Design } from '../src/shared/cover/doc';
import { CoverDesigner } from '../src/renderer/cover/CoverDesigner';

let root: Root | null = null;
const w = window as unknown as { cadrel: unknown; bench: unknown };
const open = (design: Design) => {
  const text = serialize(design);
  w.cadrel = {
    cover: {
      open: async () => ({ text, path: 'Art/Front.cadrel-cover.json', fileId: 'd', version: 1, assetId: null, pictures: [] }),
      image: async () => { throw new Error('none'); },
      fonts: async () => []
    }
  };
  root?.unmount();
  localStorage.clear();
  const host = document.getElementById('host')!;
  root = createRoot(host);
  root.render(<CoverDesigner projectId="p" projectName="Book" kind={design.kind} openPath="Art/Front.cadrel-cover.json" fields={{ title: '', series: '', author: '' }} pictures={[]} may={{ write: true }} onClose={() => undefined} />);
};
w.bench = { open, addLayer, newDesign, newImage, newShape, newText, setFrame };
