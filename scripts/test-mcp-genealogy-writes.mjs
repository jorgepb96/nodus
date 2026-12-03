// The genealogy MCP writes: an agent keeps the family tree up to date (persons, kinship,
// life events, archive documents with files and links, evidence and portraits) through
// the real tool handlers and repositories, against a throwaway vault.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installRuntimeHooks } from './lib/tsRuntimeHooks.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

if (!process.argv.includes('--electron-mcp-test')) {
  execFileSync(
    path.join(repoRoot, 'node_modules/.bin/electron'),
    [path.join(repoRoot, 'scripts/test-mcp-genealogy-writes.mjs'), '--electron-mcp-test'],
    { cwd: repoRoot, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit' }
  );
  process.exit(0);
}

const testParent = process.env.NODUS_USERDATA
  ? path.resolve(process.env.NODUS_USERDATA)
  : process.env.NODUS_QA_ROOT
    ? path.resolve(process.env.NODUS_QA_ROOT)
    : os.tmpdir();
await mkdir(testParent, { recursive: true });
const root = await mkdtemp(path.join(testParent, 'nodus-mcp-genealogy-test-'));
installRuntimeHooks(root);

function FakeServer() {
  this.tools = new Map();
}
FakeServer.prototype.registerTool = function registerTool(name, meta, handler) {
  this.tools.set(name, { meta, handler });
};

async function callRaw(server, name, args = {}) {
  const entry = server.tools.get(name);
  assert.ok(entry, `missing MCP tool ${name}`);
  return entry.handler(args);
}
async function call(server, name, args = {}) {
  const result = await callRaw(server, name, args);
  assert.notEqual(result.isError, true, `${name} returned an MCP error: ${JSON.stringify(result)}`);
  return JSON.parse(result.content[0].text);
}
async function callError(server, name, args = {}) {
  const result = await callRaw(server, name, args);
  assert.equal(result.isError, true, `${name} should have failed: ${JSON.stringify(result)}`);
  return JSON.parse(result.content[0].text).error;
}

// 1×1 transparent PNG.
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

try {
  const { registerTools } = require(path.join(repoRoot, 'electron/mcp/tools.ts'));
  const { getDb, closeDb } = require(path.join(repoRoot, 'electron/db/database.ts'));
  const entities = require(path.join(repoRoot, 'electron/db/entitiesRepo.ts'));
  getDb();
  const server = new FakeServer();
  registerTools(server);

  for (const name of [
    'nodus_create_person', 'nodus_update_person', 'nodus_add_relationship', 'nodus_update_relationship',
    'nodus_remove_relationship', 'nodus_create_event', 'nodus_update_event', 'nodus_create_archive_item',
    'nodus_update_archive_item', 'nodus_add_evidence', 'nodus_set_person_portrait',
  ]) {
    assert.equal(server.tools.get(name).meta.annotations.readOnlyHint, false, `${name} declares itself a write`);
  }
  assert.equal(server.tools.get('nodus_remove_relationship').meta.annotations.destructiveHint, true, 'removing a link is flagged destructive');
  assert.equal(server.tools.get('nodus_list_archive_doc_types').meta.annotations.readOnlyHint, true);

  // ── Persons ────────────────────────────────────────────────────────────────
  const grandfather = (await call(server, 'nodus_create_person', {
    displayName: 'Ana Prueba Uno',
    sex: 'male',
    birthDate: 'c. 1873',
    nameVariants: ['Anna Prueba Uno'],
    notes: 'Censo de 1890: labrador.',
  })).person;
  assert.match(grandfather.personId, /^per_/);
  assert.equal(grandfather.birthDate, 'c. 1873', 'dates are kept as written');
  assert.deepEqual(grandfather.nameVariants, ['Anna Prueba Uno']);
  const grandmother = (await call(server, 'nodus_create_person', { displayName: 'Berta Prueba Dos', sex: 'female' })).person;
  const father = (await call(server, 'nodus_create_person', { displayName: 'Carlos Prueba Tres', sex: 'male' })).person;
  const uncle = (await call(server, 'nodus_create_person', { displayName: 'Diego Prueba Tres', sex: 'male' })).person;
  assert.equal(entities.getPerson(father.personId).sex, 'male', 'the person reached the vault');

  const namesake = await call(server, 'nodus_create_person', { displayName: 'Ana Prueba Uno' });
  assert.ok(namesake.possibleDuplicates?.some((p) => p.personId === grandfather.personId), 'a namesake is reported as a possible duplicate');

  const appended = (await call(server, 'nodus_update_person', {
    personId: grandfather.personId,
    appendNote: 'Búsqueda sin resultado: padrón de 1880, calle Mayor.',
    addNameVariants: ['A. Prueba'],
    deathDate: '1931',
  })).person;
  assert.equal(appended.notes, 'Censo de 1890: labrador.\n\nBúsqueda sin resultado: padrón de 1880, calle Mayor.', 'appendNote keeps the earlier notes');
  assert.ok(appended.nameVariants.includes('A. Prueba') && appended.nameVariants.includes('Anna Prueba Uno'), 'name variants accumulate');
  assert.equal(appended.deathDate, '1931');
  const cleared = (await call(server, 'nodus_update_person', { personId: grandfather.personId, deathDate: null })).person;
  assert.equal(cleared.deathDate, null, 'null clears a date');
  assert.equal((await callError(server, 'nodus_update_person', { personId: grandfather.personId, notes: 'x', appendNote: 'y' })).category, 'invalid_input');
  assert.equal((await callError(server, 'nodus_update_person', { personId: 'per_missing', appendNote: 'y' })).category, 'not_found');

  // ── Kinship ────────────────────────────────────────────────────────────────
  const fatherLink = (await call(server, 'nodus_add_relationship', {
    type: 'parent', fromPersonId: grandfather.personId, toPersonId: father.personId,
  })).relationship;
  assert.equal(fatherLink.fromPersonId, grandfather.personId);
  assert.match(fatherLink.meaning, /Ana Prueba Uno is a parent of Carlos Prueba Tres/);
  await call(server, 'nodus_add_relationship', {
    type: 'parent', fromPersonId: grandmother.personId, toPersonId: father.personId,
    notes: 'Probable: mismos apellidos y domicilio en el padrón de 1880.',
  });
  await call(server, 'nodus_add_relationship', { type: 'spouse', fromPersonId: grandmother.personId, toPersonId: grandfather.personId });
  const uncleLink = (await call(server, 'nodus_add_relationship', { type: 'sibling', fromPersonId: uncle.personId, toPersonId: father.personId })).relationship;

  const again = await call(server, 'nodus_add_relationship', {
    type: 'parent', fromPersonId: grandfather.personId, toPersonId: father.personId, notes: 'Confirmado por el acta de bautismo.',
  });
  assert.equal(again.relationship.relId, fatherLink.relId, 're-adding a link updates it instead of duplicating it');
  assert.equal(again.relationship.notes, 'Confirmado por el acta de bautismo.');

  const loop = await callError(server, 'nodus_add_relationship', { type: 'parent', fromPersonId: father.personId, toPersonId: grandfather.personId });
  assert.equal(loop.category, 'invalid_input', 'a child cannot become their own ancestor');
  assert.match(loop.message, /fromPersonId is the parent/);
  assert.equal((await callError(server, 'nodus_add_relationship', { type: 'spouse', fromPersonId: father.personId, toPersonId: father.personId })).category, 'invalid_input');
  assert.equal((await callError(server, 'nodus_add_relationship', { type: 'spouse', fromPersonId: father.personId, toPersonId: 'per_missing' })).category, 'not_found');

  const thirdParent = await call(server, 'nodus_add_relationship', { type: 'parent', fromPersonId: uncle.personId, toPersonId: father.personId });
  assert.equal(thirdParent.warnings.length, 1, 'a third birth parent is flagged');
  const corrected = await call(server, 'nodus_update_relationship', {
    relId: thirdParent.relationship.relId, type: 'sibling', notes: 'Era hermano, no padre.',
  });
  assert.equal(corrected.relationship.type, 'sibling', 'a link can change type');
  assert.deepEqual(corrected.warnings, []);
  const adoptive = await call(server, 'nodus_update_relationship', { relId: fatherLink.relId, adoptive: true });
  assert.equal(adoptive.relationship.adoptive, true);
  const biological = await call(server, 'nodus_update_relationship', { relId: fatherLink.relId, adoptive: false, notes: null });
  assert.equal(biological.relationship.adoptive, false, 'the adoptive flag can be cleared');
  assert.equal(biological.relationship.notes, null, 'null clears the notes');

  const removed = await call(server, 'nodus_remove_relationship', { relId: uncleLink.relId });
  assert.equal(removed.removed.relId, uncleLink.relId);
  assert.equal((await callError(server, 'nodus_remove_relationship', { relId: uncleLink.relId })).category, 'not_found');
  assert.ok(entities.getPerson(uncle.personId), 'removing a link keeps both persons');

  // ── Life events ────────────────────────────────────────────────────────────
  const census = (await call(server, 'nodus_create_event', {
    type: 'census', date: '1880', label: 'Vecino de la calle Mayor', place: 'Villa de Ejemplo',
    participants: [{ personId: grandfather.personId, role: 'principal' }, { personId: father.personId, role: 'child' }],
  })).event;
  assert.equal(census.place, 'Villa de Ejemplo');
  const sameSpot = (await call(server, 'nodus_create_event', {
    type: 'residence', date: '1890', place: 'villa de ejemplo', participants: [{ personId: grandfather.personId, role: 'principal' }],
  })).event;
  assert.equal(sameSpot.place, 'Villa de Ejemplo', 'a place name is matched case-insensitively');
  const edited = (await call(server, 'nodus_update_event', {
    eventId: census.eventId,
    date: '1881',
    notes: 'Hoja 12.',
    addParticipants: [{ personId: grandmother.personId, role: 'spouse' }],
    removeParticipants: [{ personId: father.personId, role: 'child' }],
  })).event;
  assert.equal(edited.date, '1881');
  assert.deepEqual(edited.participants.map((p) => p.personId).sort(), [grandfather.personId, grandmother.personId].sort());
  assert.equal((await callError(server, 'nodus_create_event', { type: 'birth', participants: [{ personId: 'per_missing', role: 'principal' }] })).category, 'not_found');

  // ── Archive: link, transcription, files ───────────────────────────────────
  const docTypes = await call(server, 'nodus_list_archive_doc_types', { query: 'notarial', genealogyOnly: false, limit: 50, offset: 0 });
  assert.ok(docTypes.docTypes.some((d) => d.id === 'acta_notarial'), 'document types are listed with their ids');
  assert.ok(docTypes.docTypes.every((d) => Array.isArray(d.fields)), 'each type lists its metadata fields');

  const link = (await call(server, 'nodus_create_archive_item', {
    title: 'Censo de 1890, imagen 1',
    url: 'https://example.org/censo/1890?page=1',
    source: 'Archivo de ejemplo',
    text: 'Ana Prueba Uno, 30 años, labrador.',
    personIds: [grandfather.personId],
    tags: ['censo'],
    folders: ['Censos'],
  })).item;
  assert.equal(link.kind, 'text');
  assert.equal(link.source, 'Archivo de ejemplo · https://example.org/censo/1890?page=1', 'the link is kept as provenance');
  assert.deepEqual(link.folders, ['Censos'], 'a missing folder is created');
  assert.deepEqual(link.linkedPersons.map((p) => p.personId), [grandfather.personId]);

  const notary = (await call(server, 'nodus_create_archive_item', {
    title: 'Escritura de partición', docType: 'acta_notarial', metadata: { referencia: 'Legajo 3, folio 12', inventado: 'x' }, folders: ['censos'],
  })).item;
  assert.equal(notary.docType, 'acta_notarial');
  assert.deepEqual(notary.metadata, { referencia: 'Legajo 3, folio 12' }, 'metadata keeps only the type\'s own fields');
  assert.deepEqual(notary.folders, ['Censos'], 'folder names match case-insensitively');
  assert.equal((await callError(server, 'nodus_create_archive_item', { title: 'x', docType: 'no_such_type', text: 'y' })).category, 'invalid_input');
  assert.equal((await callError(server, 'nodus_create_archive_item', { title: 'Vacía' })).category, 'invalid_input');

  const filesDir = path.join(root, 'files');
  await mkdir(filesDir, { recursive: true });
  const csvPath = path.join(filesDir, 'padron-1880.csv');
  await writeFile(csvPath, 'nombre,edad,calle\nAna Prueba Uno,42,Mayor\n');
  const fromPath = await call(server, 'nodus_create_archive_item', {
    title: 'Padrón de 1880 (vaciado)', filePath: csvPath, personIds: [grandfather.personId, grandmother.personId],
  });
  assert.equal(fromPath.duplicate, false);
  assert.equal(fromPath.item.kind, 'csv');
  assert.equal(fromPath.item.hasFile, true, 'the file bytes are stored in the vault');
  assert.equal(fromPath.item.fileName, 'padron-1880.csv');
  const reAdded = await call(server, 'nodus_create_archive_item', { title: 'Otra vez', filePath: csvPath, personIds: [father.personId] });
  assert.equal(reAdded.duplicate, true, 'the same file is detected');
  assert.equal(reAdded.item.itemId, fromPath.item.itemId);
  assert.ok(reAdded.item.linkedPersons.some((p) => p.personId === father.personId), 'a re-added file still gets the new person links');

  const fromBase64 = (await call(server, 'nodus_create_archive_item', {
    title: 'Nota de prueba',
    fileBase64: Buffer.from('Texto de prueba sin contenido real.').toString('base64'),
    fileName: 'nota.txt',
    personIds: [grandmother.personId],
  })).item;
  assert.equal(fromBase64.kind, 'text');
  assert.equal(fromBase64.fileName, 'nota.txt');

  assert.equal((await callError(server, 'nodus_create_archive_item', { title: 'x', filePath: 'relativo.pdf' })).category, 'invalid_input');
  assert.equal((await callError(server, 'nodus_create_archive_item', { title: 'x', filePath: path.join(filesDir, 'missing.pdf') })).category, 'invalid_input');
  const secretPath = path.join(filesDir, 'id_rsa');
  await writeFile(secretPath, 'not a document');
  const refused = await callError(server, 'nodus_create_archive_item', { title: 'x', filePath: secretPath });
  assert.equal(refused.category, 'invalid_input', 'files that are not documents or images are refused');
  assert.equal((await callError(server, 'nodus_create_archive_item', { title: 'x', fileBase64: 'AAAA', fileName: 'tool.exe' })).category, 'invalid_input', 'an unknown extension is not relabelled');
  assert.equal((await callError(server, 'nodus_create_archive_item', { title: 'x', fileBase64: 'AAAA' })).category, 'invalid_input', 'fileBase64 needs a fileName');
  assert.equal((await callError(server, 'nodus_create_archive_item', { title: 'x', filePath: csvPath, fileBase64: 'AAAA', fileName: 'a.txt' })).category, 'invalid_input', 'only one file input at a time');
  const privateUrl = await callError(server, 'nodus_create_archive_item', { title: 'x', fileUrl: 'http://127.0.0.1:9/acta.pdf' });
  assert.equal(privateUrl.category, 'invalid_input', 'downloads never reach this machine or the local network');

  const updatedItem = (await call(server, 'nodus_update_archive_item', {
    itemId: link.itemId,
    url: 'https://example.org/censo/1890?page=2',
    addTags: ['parroquia'],
    removeTags: ['censo'],
    linkPersonIds: [father.personId],
    unlinkPersonIds: [grandfather.personId],
    docType: 'acta_notarial',
  })).item;
  assert.equal(updatedItem.source, 'Archivo de ejemplo · https://example.org/censo/1890?page=1 · https://example.org/censo/1890?page=2');
  assert.deepEqual(updatedItem.tags, ['parroquia']);
  assert.deepEqual(updatedItem.linkedPersons.map((p) => p.personId), [father.personId]);
  const sameUrl = (await call(server, 'nodus_update_archive_item', { itemId: link.itemId, url: 'https://example.org/censo/1890?page=2' })).item;
  assert.equal(sameUrl.source, updatedItem.source, 'a link already in the provenance is not repeated');

  // ── Evidence ───────────────────────────────────────────────────────────────
  const evidence = (await call(server, 'nodus_add_evidence', {
    targetKind: 'person', targetId: grandfather.personId, archiveItemId: link.itemId,
    quote: 'Ana Prueba Uno, 30 años', location: 'imagen 1', role: 'supports', certainty: 0.8,
  })).evidence;
  assert.equal(evidence.archiveItemTitle, 'Censo de 1890, imagen 1');
  await call(server, 'nodus_add_evidence', { targetKind: 'event', targetId: census.eventId, archiveItemId: fromPath.item.itemId, role: 'supports' });
  assert.equal((await callError(server, 'nodus_add_evidence', { targetKind: 'event', targetId: 'evt_missing', archiveItemId: link.itemId, role: 'supports' })).category, 'not_found');

  // ── Portrait ───────────────────────────────────────────────────────────────
  const portrait = await call(server, 'nodus_set_person_portrait', { personId: grandmother.personId, fileBase64: PNG_1PX, fileName: 'berta.png' });
  assert.equal(portrait.person.hasPortrait, true);
  assert.ok(entities.getPersonPortrait(grandmother.personId), 'the portrait bytes are stored');
  assert.equal((await callError(server, 'nodus_set_person_portrait', { personId: father.personId, archiveItemId: fromPath.item.itemId })).category, 'invalid_input', 'a non-image archive entry cannot be a portrait');
  assert.equal((await callError(server, 'nodus_set_person_portrait', { personId: father.personId })).category, 'invalid_input');

  // ── The ficha read back through MCP carries everything an agent needs next ──
  const ficha = await call(server, 'nodus_get_person', { personId: grandfather.personId });
  assert.match(ficha.notes, /Búsqueda sin resultado/);
  assert.deepEqual(ficha.kinIds.children.map((p) => p.personId), [father.personId]);
  assert.deepEqual(ficha.kinIds.spouses.map((p) => p.personId), [grandmother.personId]);
  assert.ok(ficha.relationships.some((r) => r.relId === fatherLink.relId), 'relationships carry their relId');
  assert.ok(ficha.events.some((e) => e.eventId === census.eventId && e.role === 'principal'), 'events carry their eventId and role');
  assert.ok(ficha.evidence.some((e) => e.evidenceId === evidence.evidenceId && e.archiveItemId === link.itemId), 'evidence points at its archive entry');
  assert.ok(ficha.documents.some((d) => d.itemId === fromPath.item.itemId), 'linked documents are listed');
  assert.ok(ficha.documents.some((d) => d.itemId === link.itemId), 'citing a document links it to the person');

  closeDb();
  console.log('MCP genealogy write tools: OK');
} finally {
  await rm(root, { recursive: true, force: true });
}
