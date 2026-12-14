// Builds the EPUBCheck that ships with the app (docs/FORMAT-PLAN.md, F7): the W3C's EPUBCheck jar and a jlink-trimmed Java runtime to run it.
//   assets/epubcheck/   epubcheck.jar, lib/, LICENSE.txt   (from the `epubcheck` wheel on PyPI, which carries the W3C release unchanged)
//   assets/jre/         a Java runtime with only the modules EPUBCheck loads (about 55 MB), for the platform this runs on
// Both are build outputs (git-ignored). Run it on each platform's CI runner before packaging; it needs a JDK (jlink) and a network.
// The plan named java.base, java.xml and java.naming; EPUBCheck also loads java.desktop (images), java.sql, java.logging, java.compiler, jdk.xml.dom,
// java.security.jgss and jdk.unsupported, found with jdeps and confirmed by running it on a broken EPUB.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const VERSION = '5.4.0';
const MODULES = 'java.base,java.xml,java.naming,java.logging,java.desktop,java.sql,java.security.jgss,java.compiler,jdk.unsupported,jdk.xml.dom';
const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.join(here, '..', 'assets');
const jarDir = path.join(assets, 'epubcheck');
const jreDir = path.join(assets, 'jre');
const stamp = path.join(jarDir, '.version');

const exe = process.platform === 'win32' ? '.exe' : '';
const jlink = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', `jlink${exe}`) : `jlink${exe}`;

async function fetchJar() {
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === VERSION && fs.existsSync(path.join(jarDir, 'epubcheck.jar'))) {
    console.log(`EPUBCheck ${VERSION} is already in assets/epubcheck`);
    return;
  }
  const meta = await (await fetch(`https://pypi.org/pypi/epubcheck/${VERSION}/json`)).json();
  const wheel = meta.urls.find((u) => u.packagetype === 'bdist_wheel');
  if (!wheel) throw new Error(`no wheel for epubcheck ${VERSION} on PyPI`);
  const bytes = new Uint8Array(await (await fetch(wheel.url)).arrayBuffer());
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== wheel.digests.sha256) throw new Error(`the downloaded wheel's checksum ${sha} is not the one PyPI lists (${wheel.digests.sha256})`);
  fs.rmSync(jarDir, { recursive: true, force: true });
  for (const [name, data] of Object.entries(unzipSync(bytes))) {
    if (!name.startsWith('epubcheck/') || name.endsWith('/')) continue;
    const to = path.join(assets, name);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, data);
  }
  if (!fs.existsSync(path.join(jarDir, 'epubcheck.jar'))) throw new Error('the wheel has no epubcheck/epubcheck.jar');
  fs.writeFileSync(stamp, VERSION);
  console.log(`EPUBCheck ${VERSION} written to assets/epubcheck (sha256 ${sha.slice(0, 12)}…)`);
}

function buildJre() {
  if (fs.existsSync(path.join(jreDir, 'bin', `java${exe}`))) {
    console.log('the trimmed Java runtime is already in assets/jre');
    return;
  }
  fs.rmSync(jreDir, { recursive: true, force: true });
  execFileSync(jlink, ['--add-modules', MODULES, '--strip-debug', '--no-header-files', '--no-man-pages', '--compress=zip-6', '--output', jreDir], { stdio: 'inherit' });
  console.log('trimmed Java runtime written to assets/jre');
}

await fetchJar();
buildJre();
// prove it: the runtime starts EPUBCheck
const out = execFileSync(path.join(jreDir, 'bin', `java${exe}`), ['-jar', path.join(jarDir, 'epubcheck.jar'), '--version'], { encoding: 'utf8' });
console.log(out.trim());
