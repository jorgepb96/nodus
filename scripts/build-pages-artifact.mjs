import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED_CNAME = 'nodusresearch.com';

const LATEST_PLUGIN_URL = 'https://github.com/jorgepb96/nodus/releases/latest/download/nodus-zotero.xpi';
const PLUGIN_URL = /^https:\/\/github\.com\/jorgepb96\/nodus\/releases\/download\/(?:zotero-)?v\d+\.\d+\.\d+(?:\.\d+)?\/nodus-zotero\.xpi$/;

/**
 * Plugin-only releases (zotero-vX.Y.Z.N) are never Latest, so the source's
 * /releases/latest/ XPI link would serve an older plugin. The deploy's release scan
 * (scripts/github-release-downloads.mjs) names the newest one; every page links it.
 * Without that data the latest-release link stays. Returns the files changed.
 */
export function linkNewestZoteroPlugin(output) {
  let plugin = null;
  try { plugin = JSON.parse(fs.readFileSync(path.join(output, 'data', 'github-release-downloads.json'), 'utf8')).zoteroPlugin; } catch {}
  const url = plugin && typeof plugin.url === 'string' && PLUGIN_URL.test(plugin.url) ? plugin.url : null;
  if (!url) return [];
  const changed = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(file); continue; }
      if (!/\.(html|js|mjs|json|xml|txt)$/.test(entry.name)) continue;
      const text = fs.readFileSync(file, 'utf8');
      if (!text.includes(LATEST_PLUGIN_URL)) continue;
      fs.writeFileSync(file, text.split(LATEST_PLUGIN_URL).join(url));
      changed.push(path.relative(output, file));
    }
  };
  walk(output);
  return changed;
}

export function preparePagesArtifact(root = repoRoot, destination = path.join(root, 'pages-artifact')) {
  const siteRoot = path.join(root, 'site');
  const output = path.resolve(destination);
  const forbidden = new Set([path.resolve(root), path.resolve(siteRoot), path.parse(output).root]);
  if (forbidden.has(output)) throw new Error(`Unsafe Pages artifact destination: ${output}`);

  const sourceCname = fs.readFileSync(path.join(siteRoot, 'CNAME'), 'utf8').trim();
  if (sourceCname !== EXPECTED_CNAME) {
    throw new Error(`site/CNAME must contain only ${EXPECTED_CNAME}; found ${sourceCname || '(empty)'}.`);
  }

  fs.rmSync(output, { recursive: true, force: true });
  fs.cpSync(siteRoot, output, { recursive: true, preserveTimestamps: true });

  const artifactCname = fs.readFileSync(path.join(output, 'CNAME'), 'utf8').trim();
  if (artifactCname !== EXPECTED_CNAME) {
    throw new Error(`The generated Pages artifact lost its ${EXPECTED_CNAME} CNAME.`);
  }
  if (!fs.existsSync(path.join(output, '.nojekyll'))) {
    throw new Error('The generated Pages artifact lost site/.nojekyll.');
  }
  const linked = linkNewestZoteroPlugin(output);
  if (linked.length) console.log(`Zotero plugin links point to the newest plugin release in ${linked.length} files.`);
  return output;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const output = preparePagesArtifact();
  console.log(`Prepared ${path.relative(repoRoot, output)} with CNAME ${EXPECTED_CNAME}.`);
}
