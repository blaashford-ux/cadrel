// Copies the shipped spelling dictionaries (and their licences) into a folder, named by language.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export function copyDictionaries(to) {
  fs.mkdirSync(to, { recursive: true });
  for (const [tag, name] of [['en-US', 'dictionary-en'], ['en-GB', 'dictionary-en-gb'], ['en-AU', 'dictionary-en-au'], ['en-CA', 'dictionary-en-ca']]) {
    const from = require.resolve.paths(name).map((p) => path.join(p, name)).find((p) => fs.existsSync(path.join(p, 'index.dic')));
    if (!from) throw new Error(`${name} is not installed`);
    fs.copyFileSync(path.join(from, 'index.aff'), path.join(to, `${tag}.aff`));
    fs.copyFileSync(path.join(from, 'index.dic'), path.join(to, `${tag}.dic`));
    fs.copyFileSync(path.join(from, 'license'), path.join(to, `${tag}.license`));
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) copyDictionaries(path.resolve(process.argv[2]));
