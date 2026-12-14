/**
 * Test harness (not part of the app): the app's `--format-export` start-up path, in a bare Electron main process.
 *   electron headlessSmoke.js --format-export <request.json> <repoRoot>   (or CADREL_HARNESS_ROOT in the environment)
 */
import { app } from 'electron';
import { createRequire } from 'node:module';
import path from 'node:path';
import { runFormatExport } from './headless';

app.disableHardwareAcceleration();
app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  const request = process.argv[process.argv.indexOf('--format-export') + 1];
  const root = process.env.CADREL_HARNESS_ROOT ?? process.argv[process.argv.length - 1];
  await runFormatExport(request, { fontsDir: path.join(root, 'assets', 'fonts'), pagedJsPath: path.join(path.dirname(createRequire(path.join(root, 'package.json')).resolve('pagedjs')), '..', 'dist', 'paged.polyfill.js') });
  app.exit(0);
});
