// The installer filenames are a PUBLIC CONTRACT, and nothing used to hold them.
//
// https://github.com/jorgepb96/nodus/releases/latest/download/Nodus-mac-arm64.dmg
// is what the site's download buttons, the README and every electron-updater
// manifest resolve. Those URLs outlive any one release: an install from a year
// ago auto-updates through them.
//
// electron-builder derives each filename from `build.artifactName`. That template
// used to interpolate ${productName}, so renaming the product to "Nodus Research"
// in 4.2.4 silently renamed every artifact — `Nodus Research-linux-amd64.deb` —
// and the v4.2.4 release failed at upload on all three platforms. Nothing had
// connected the template to the names the rest of the project depends on, so the
// break was invisible until the release ran.
//
// This file is that connection. AppImage now omits "linux" in its canonical
// name, with an identical legacy alias preserving existing download links.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INSTALLER_KEYS } from './github-release-downloads.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(repoRoot, relative), 'utf8');
const pkg = JSON.parse(read('package.json'));
const templateFor = (target) => target.ext === 'AppImage' ? pkg.build.appImage.artifactName : pkg.build.artifactName;

/** What electron-builder would name each artifact, from the real template. */
function artifactName(template, { os, arch, ext }) {
  return template
    .replaceAll('${productName}', pkg.build.productName)
    .replaceAll('${name}', pkg.name)
    .replaceAll('${version}', pkg.version)
    .replaceAll('${os}', os)
    .replaceAll('${arch}', arch)
    .replaceAll('${ext}', ext);
}

const PUBLISHED = [
  { os: 'mac', arch: 'arm64', ext: 'dmg', name: 'Nodus-mac-arm64.dmg' },
  { os: 'mac', arch: 'arm64', ext: 'zip', name: 'Nodus-mac-arm64.zip' },
  { os: 'mac', arch: 'x64', ext: 'dmg', name: 'Nodus-mac-x64.dmg' },
  { os: 'mac', arch: 'x64', ext: 'zip', name: 'Nodus-mac-x64.zip' },
  { os: 'win', arch: 'x64', ext: 'exe', name: 'Nodus-win-x64.exe' },
  { os: 'linux', arch: 'amd64', ext: 'deb', name: 'Nodus-linux-amd64.deb' },
  { os: 'linux', arch: 'x86_64', ext: 'AppImage', name: 'Nodus-x86_64.AppImage' },
  { os: 'linux', arch: 'x86_64', ext: 'rpm', name: 'Nodus-linux-x86_64.rpm' },
];

test('THE REGRESSION: the artifact template does not interpolate the product name', () => {
  // The whole failure in one line. A display name can be rebranded at any time,
  // and doing so must not touch a single published URL.
  assert.doesNotMatch(pkg.build.artifactName, /\$\{productName\}/,
    'artifactName must not depend on productName: renaming the product would rename every download URL');
  assert.ok(pkg.build.artifactName.startsWith('Nodus-'),
    `artifactName must start with the literal "Nodus-", got ${pkg.build.artifactName}`);
});

test('every artifact electron-builder builds is named exactly what is published', () => {
  for (const target of PUBLISHED) {
    assert.equal(artifactName(templateFor(target), target), target.name);
  }
});

test('renaming the product cannot move a single download URL', () => {
  // Proves the property rather than the current value: pretend the product is
  // called something else entirely and check the filenames do not budge.
  const rebranded = { ...pkg, build: { ...pkg.build, productName: 'Something Else Entirely' } };
  for (const target of PUBLISHED) {
    const name = (target.ext === 'AppImage' ? rebranded.build.appImage.artifactName : rebranded.build.artifactName)
      .replaceAll('${os}', target.os).replaceAll('${arch}', target.arch).replaceAll('${ext}', target.ext);
    assert.equal(name, target.name);
  }
});

test('no artifact filename contains a space', () => {
  // A space becomes %20 in a download URL and breaks hand-written links and
  // shell one-liners alike. "Nodus Research-linux-amd64.deb" was exactly this.
  for (const target of PUBLISHED) {
    assert.doesNotMatch(artifactName(templateFor(target), target), /\s/, target.name);
  }
});

test('the uploader expects the names the builder produces', () => {
  const uploader = read('scripts/upload-release-assets.mjs');
  for (const target of PUBLISHED) {
    assert.ok(uploader.includes(`'${target.name}'`),
      `upload-release-assets.mjs must expect ${target.name}`);
  }
  // And it selects by literal prefixes of the same pinned template, never by a
  // pattern derived from the product name.
  for (const prefix of ['Nodus-mac-arm64', 'Nodus-mac-x64', 'Nodus-win', 'Nodus-linux']) {
    assert.ok(uploader.includes(`'${prefix}'`), `upload-release-assets.mjs must select by ${prefix}`);
  }
});

test('the release workflow verifies the same names before publishing', () => {
  const workflow = read('.github/workflows/release-build.yml');
  // Intel is appended after publication, so its own workflow verifies it.
  const intel = read('.github/workflows/release-macos-intel.yml');
  for (const target of PUBLISHED.filter((target) => target.ext !== 'zip')) {
    const isIntel = target.os === 'mac' && target.arch === 'x64';
    assert.ok((isIntel ? intel : workflow).includes(target.name), `the release workflow must verify ${target.name}`);
  }
});

test('the download links the public actually clicks resolve to these names', () => {
  const base = 'https://github.com/jorgepb96/nodus/releases/latest/download/';
  const page = read('site/app/index.html');
  for (const name of ['Nodus-mac-arm64.dmg', 'Nodus-mac-x64.dmg', 'Nodus-win-x64.exe', 'Nodus-linux-amd64.deb', 'Nodus-linux-x86_64.AppImage', 'Nodus-linux-x86_64.rpm']) {
    assert.ok(page.includes(`${base}${name}`), `site/app/index.html links ${name}`);
  }
  const readme = read('README.md');
  for (const name of ['Nodus-mac-arm64.dmg', 'Nodus-mac-x64.dmg']) {
    assert.ok(readme.includes(`${base}${name}`), `README.md links ${name}`);
  }
});

test('every README download counter reads a count the deploy publishes', () => {
  // A counter is an <img> whose src is a shields.io lookup into
  // site/data/github-release-downloads.json, which scripts/github-release-downloads.mjs
  // writes at deploy time. Rename a key there and the badges silently read
  // "no result" instead of failing, so the two sides are checked against each other.
  const base = 'https://github.com/jorgepb96/nodus/releases/latest/download/';
  const readme = read('README.md');
  const rows = readme.split('\n').filter((line) => line.includes(base));
  // Plugin-only releases (zotero-vX.Y.Z.N) are never Latest, so /releases/latest/ would
  // serve the plugin of the last desktop release: the Zotero row links its newest tag.
  const zoteroRows = readme.split('\n').filter((line) => /releases\/download\/zotero-v\d+\.\d+\.\d+\.\d+\/nodus-zotero\.xpi/.test(line));
  assert.equal(zoteroRows.length, 1, 'README.md links the newest plugin-only release in one row');
  const manifestVersion = JSON.parse(read('zotero-plugin/manifest.json')).version;
  assert.ok(zoteroRows[0].includes(`/releases/download/zotero-v${manifestVersion}/nodus-zotero.xpi`) || !/^\d+\.\d+\.\d+\.\d+$/.test(manifestVersion),
    `the Zotero row links zotero-v${manifestVersion}, the plugin version in zotero-plugin/manifest.json`);

  const ROW_KEYS = [
    { name: 'Nodus-mac-arm64.dmg', key: 'macosArm64' },
    { name: 'Nodus-mac-x64.dmg', key: 'macosIntel' },
    { name: 'Nodus-win-x64.exe', key: 'windows' },
    { name: 'Nodus-linux-amd64.deb', key: 'linuxDeb' },
    { name: 'Nodus-linux-x86_64.rpm', key: 'linuxRpm' },
    { name: 'Nodus-linux-x86_64.AppImage', key: 'linuxAppImage' },
  ];
  assert.deepEqual([...INSTALLER_KEYS].sort(), ROW_KEYS.map((row) => row.key).sort(),
    'every count the deploy publishes belongs to a row of the download table');

  const queries = (line) => [...line.matchAll(/query=%24\.([A-Za-z0-9.]+)/g)].map((match) => match[1]);
  const header = readme.split('\n').find((line) => line.startsWith('| | Platform |'));
  assert.equal(header, '| | Platform | Latest installer | Total downloads | Latest version downloads |',
    'the table names its two counter columns');

  // Every row reads its all-time count first and the latest release's second.
  const counted = ROW_KEYS.map(({ name, key }) => ({ name, key: `installers.${key}` }));
  assert.deepEqual(queries(zoteroRows[0]), ['zotero', 'latest.zotero'], 'the Zotero row counts $.zotero and $.latest.zotero');
  for (const { name, key } of counted) {
    const row = rows.filter((line) => line.includes(`${base}${name}`));
    assert.equal(row.length, 1, `README.md offers ${name} in exactly one row`);
    assert.deepEqual(queries(row[0]), [key, `latest.${key}`],
      `the ${name} row counts $.${key} and $.latest.${key}`);
  }

  // Two totals close the table: installers alone first, then with the Zotero plugin.
  const totals = readme.split('\n').filter((line) => line.startsWith('| | **Total'));
  assert.deepEqual(totals.map((line) => line.split('|')[2].trim()),
    ['**Total without the Zotero plugin**', '**Total with the Zotero plugin**'],
    'the table ends with the total without the Zotero plugin, then the total with it');
  assert.deepEqual(queries(totals[0]), ['total', 'latest.total'],
    'the first Total row sums the installers only');
  assert.deepEqual(queries(totals[1]), ['overall', 'latest.overall'],
    'the second Total row adds the Zotero plugin');
});

test('the counters the README reads exist in what the generator writes', async () => {
  const { sumReleaseDownloads } = await import('./github-release-downloads.mjs');
  const stats = sumReleaseDownloads([{ tag_name: 'v1.0.0', published_at: '2026-01-01T00:00:00Z', assets: [] }]);
  const readme = read('README.md');
  const keys = [...readme.matchAll(/github-release-downloads\.json&amp;query=%24\.([A-Za-z0-9.]+)/g)].map((m) => m[1]);
  assert.ok(keys.length >= 17, 'header badge plus two counters per row');
  for (const key of keys) {
    const value = key.split('.').reduce((node, part) => node?.[part], stats);
    assert.equal(typeof value, 'number', `$.${key} is a count the deploy publishes`);
  }
});
