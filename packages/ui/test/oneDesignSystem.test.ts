// Pages do not make their own dialogs or use the system box; they use @cadrel/ui (docs/UX-PLAN.md step 15). These files still do, from before.
// The list may only shrink: move a file to the shared components and take it off.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const packages = path.resolve(__dirname, '../..');
const STILL_THEIR_OWN = [
  'finance-desktop/src/renderer/views/KdpReportImport.tsx',
  'finance-desktop/src/renderer/views/Payments.tsx',
  'finance-desktop/src/renderer/views/Payouts.tsx',
  'finance-desktop/src/renderer/views/Royalties.tsx',
  'finance-desktop/src/renderer/views/SalesCalibration.tsx',
  'market-desktop/src/renderer/NotesButton.tsx',
  'market-desktop/src/renderer/views/BookDetailView.tsx',
  'market-desktop/src/renderer/views/CommunitySources.tsx',
  'market-desktop/src/renderer/views/KeywordsView.tsx',
  'market-desktop/src/renderer/views/MyBooksView.tsx',
  'market-desktop/src/renderer/views/SettingsView.tsx',
  'shell/src/renderer/Files.tsx',
  'shell/src/renderer/Home.tsx',
  'shell/src/renderer/LaunchEditors.tsx',
  'shell/src/renderer/PeopleRoles.tsx',
  'shell/src/renderer/Preflight.tsx',
  'shell/src/renderer/Production.tsx',
  'shell/src/renderer/Projects.tsx',
  'shell/src/renderer/StudioManager.tsx',
  'shell/src/renderer/StudioSwitcher.tsx',
  'shell/src/renderer/TaskPanel.tsx',
  'shell/src/renderer/WorkflowBuilder.tsx',
  'write-mobile/src/mobile/main.tsx',
  'write/src/renderer/AboutDialog.tsx',
  'write/src/renderer/AiDialog.tsx',
  'write/src/renderer/BetaReadDialog.tsx',
  'write/src/renderer/BookDetailsDialog.tsx',
  'write/src/renderer/DesignEditions.tsx',
  'write/src/renderer/ExportDialog.tsx',
  'write/src/renderer/FileLockBar.tsx',
  'write/src/renderer/FormatPage.tsx',
  'write/src/renderer/ImportReviewDialog.tsx',
  'write/src/renderer/JoinDialog.tsx',
  'write/src/renderer/NewProjectDialog.tsx',
  'write/src/renderer/OmnibusDialog.tsx',
  'write/src/renderer/ProgressDialog.tsx',
  'write/src/renderer/ProjectSettingsDialog.tsx',
  'write/src/renderer/PromptDialog.tsx',
  'write/src/renderer/QuickSwitcher.tsx',
  'write/src/renderer/ReferenceWindow.tsx',
  'write/src/renderer/RelinkDialog.tsx',
  'write/src/renderer/SettingsDialog.tsx',
  'write/src/renderer/StudioDialog.tsx',
  'write/src/renderer/SyncDialog.tsx',
  'write/src/renderer/WelcomeDialog.tsx',
  'write/src/renderer/bookTools.tsx',
];
const sources = (dir: string): string[] =>
  fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name)) : /(?<!\.test)\.tsx$/.test(e.name) ? [path.join(dir, e.name)] : [])) : [];

describe('one design system', () => {
  it('has no new dialog or system box outside @cadrel/ui, and no stale exception', () => {
    const own = fs
      .readdirSync(packages)
      .filter((p) => p !== 'ui')
      .flatMap((p) => sources(path.join(packages, p, 'src')))
      .filter((f) => /window\.(confirm|alert)\(|role="dialog"/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(packages, f).split(path.sep).join('/'))
      .sort();
    expect(own).toEqual(STILL_THEIR_OWN);
  });
});
