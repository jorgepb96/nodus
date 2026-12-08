// SVG download badges for the README header and table.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { badgeFiles, writeBadges } from './download-badges.mjs';

const stats = {
  total: 4321,
  overall: 8765,
  zotero: 4444,
  installers: { macosArm64: 1000, macosIntel: 500, windows: 700, linuxDeb: 800, linuxRpm: 600, linuxAppImage: 721 },
  latest: {
    version: 'v5.26.4',
    total: 210,
    overall: 420,
    zotero: 210,
    installers: { macosArm64: 40, macosIntel: 20, windows: 50, linuxDeb: 30, linuxRpm: 20, linuxAppImage: 50 },
  },
};

test('the README badges cover every row, both totals and the header', () => {
  const files = badgeFiles(stats);
  const expected = [
    'downloads.svg',
    'macos-arm64.svg', 'macos-arm64-latest.svg',
    'macos-intel.svg', 'macos-intel-latest.svg',
    'windows.svg', 'windows-latest.svg',
    'linux-deb.svg', 'linux-deb-latest.svg',
    'linux-rpm.svg', 'linux-rpm-latest.svg',
    'linux-appimage.svg', 'linux-appimage-latest.svg',
    'zotero.svg', 'zotero-latest.svg',
    'total.svg', 'total-latest.svg',
    'overall.svg', 'overall-latest.svg',
  ];
  assert.deepEqual([...files.keys()].map((key) => key.replace('badges/', '')).sort(), expected.sort());
});

test('badges show their counter with the table style', () => {
  const files = badgeFiles(stats);
  assert.match(files.get('badges/macos-arm64.svg'), /<title>1000<\/title>/);
  assert.match(files.get('badges/zotero-latest.svg'), /<title>210<\/title>/);
  assert.match(files.get('badges/total.svg'), /<title>4321<\/title>/);
  assert.match(files.get('badges/overall-latest.svg'), /<title>420<\/title>/);
  for (const name of ['macos-arm64.svg', 'zotero.svg', 'total.svg', 'overall-latest.svg']) {
    const svg = files.get(`badges/${name}`);
    assert.match(svg, /height="20"/);
    assert.match(svg, /fill="#374151"/);
  }
  const header = files.get('badges/downloads.svg');
  assert.match(header, /<title>DOWNLOADS: 8765<\/title>/);
  assert.match(header, /height="28"/);
  assert.match(header, /fill="#555"/);
  assert.match(header, /font-weight="bold"/);
});

test('missing counters render as zero instead of breaking the badge', () => {
  const files = badgeFiles({});
  assert.match(files.get('badges/total.svg'), /<title>0<\/title>/);
  assert.match(files.get('badges/overall.svg'), /<title>0<\/title>/);
  assert.match(files.get('badges/downloads.svg'), /<title>DOWNLOADS: 0<\/title>/);
});

test('writeBadges writes every file below the data folder', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'download-badges-'));
  try {
    const names = await writeBadges(folder, stats);
    assert.deepEqual(names.sort(), [...badgeFiles(stats).keys()].sort());
    for (const name of names) assert.match(await readFile(path.join(folder, name), 'utf8'), /^<svg /);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
