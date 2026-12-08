// What the genealogy chat is given to answer from. Every person, place and document is invented.
// Each check is a question that used to be answered wrongly: great-grandparents given as
// grandparents, facts written in the notes reported as missing, follow-ups that lost their
// subject, and long records cut before the person they were about.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installRuntimeHooks, repoRoot } from './lib/tsRuntimeHooks.mjs';

const require = createRequire(import.meta.url);
const flag = '--electron-genealogy-chat-context';
if (!process.argv.includes(flag)) {
  execFileSync(path.join(repoRoot, 'node_modules/.bin/electron'), [fileURLToPath(import.meta.url), flag],
    { cwd: repoRoot, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit' });
  process.exit(0);
}

const root = await mkdtemp(path.join(os.tmpdir(), 'nodus-genealogy-chat-context-'));
installRuntimeHooks(root);

try {
  const { personsNamedIn, excerptAround, questionTerms, linkCertainty } = require(path.join(repoRoot, 'shared/genealogyRetrieval.ts'));
  const named = ['Tomás Ocaña Campos', 'Rosa Ocaña Campos', 'Inés Ocaña', 'Inés Ocaña Campos', 'Ana Bajo Río', 'Luis Mora Gil']
    .map((name) => ({ id: name, names: [name] }));
  const who = (question) => personsNamedIn(question, named).map(({ id }) => id).sort();
  assert.deepEqual(who('¿Quién fue Tomás Ocaña Campos?'), ['Tomás Ocaña Campos'], 'shared surnames do not bring in the siblings');
  assert.deepEqual(who('quien fue tomas ocana campos'), ['Tomás Ocaña Campos'], 'neither accents nor capitals are required');
  assert.deepEqual(who('¿De dónde vienen los Mora?'), ['Luis Mora Gil'], 'a surname alone selects the family');
  assert.ok(who('¿Se casó Inés Ocaña con un Campos?').includes('Inés Ocaña'), 'a name given whole is kept even when a longer one matches too');
  assert.deepEqual(who('¿Vivió Luis Mora bajo el puente del río?'), ['Luis Mora Gil'], 'a surname that is also a word needs its capital');
  assert.deepEqual(who('¿Quién emigró a Cuba?'), []);

  const page = `${'Otro vecino, 40, labrador. '.repeat(300)}OCAÑA CAMPOS TOMAS, 31, herrero. ${'Otro vecino, 22, jornalero. '.repeat(300)}`;
  const excerpt = excerptAround(page, ['tomas', 'ocana', 'campos'], 500);
  assert.match(excerpt, /OCAÑA CAMPOS TOMAS, 31, herrero/, 'the excerpt is cut around the person');
  assert.ok(excerpt.length <= 502);
  assert.ok(questionTerms('¿Qué edad tenía en 1915?').includes('1915'));

  // ── The degree of a link is taken from its note only when the note opens with it ──
  assert.deepEqual(['Documentado: partida de bautismo.', 'Muy probable. Falta la partida.', 'PROBABLE: mismo hogar.', 'POSIBLE, sin confirmar.', 'Testimonio familiar: lo contaba su nieta.', '**Probable:** same household', 'Möglich: gleicher Ort'].map(linkCertainty),
    ['documentado', 'muy probable', 'probable', 'posible', 'testimonio familiar', 'probable', 'posible']);
  for (const note of ['No documentado: solo una conjetura.', 'Mismo hogar. Que fueran hermanos está documentado.', 'Probablemente primos.']) {
    assert.equal(linkCertainty(note), 'sin clasificar', `not guessed from "${note}"`);
  }
  assert.equal(linkCertainty('  '), null);

  const entities = require(path.join(repoRoot, 'electron/db/entitiesRepo.ts'));
  const relations = require(path.join(repoRoot, 'electron/db/relationshipsRepo.ts'));
  const archive = require(path.join(repoRoot, 'electron/db/archiveRepo.ts'));
  const { updateSettings } = require(path.join(repoRoot, 'electron/db/settingsRepo.ts'));
  const { buildGenealogyContext } = require(path.join(repoRoot, 'electron/ai/genealogyChatContext.ts'));
  const aiClient = require(path.join(repoRoot, 'electron/ai/aiClient.ts'));
  aiClient.embedQuery = async () => null;
  updateSettings({ embeddingProvider: 'openrouter', embeddingModel: 'test-model' });

  const person = (displayName, sex, notes) => entities.createPerson({ displayName, sex, notes }).personId;
  const child = person('Marta Ocaña Soto', 'female');
  const father = person('Pablo Ocaña Campos', 'male');
  const mother = person('Elena Soto Prado', 'female');
  const grandfather = person('Tomás Ocaña Nieto', 'male');
  const grandmother = person('Julia Campos Rey', 'female');
  const greatGrandfather = person('Andrés Ocaña Ortiz', 'male', 'Herrero. En el padrón de 1915 declara 41 años y vive en la calle Larga, 7.');
  const greatGrandmother = person('Clara Nieto Sanz', 'female');
  const link = (from, to, notes) => relations.addRelationship(from, to, 'parent', 'user_asserted', null, notes);
  link(father, child); link(mother, child); link(grandfather, father); link(grandmother, father);
  link(greatGrandfather, grandfather, 'Probable: falta la partida.'); link(greatGrandmother, grandfather);
  updateSettings({ treeFocusPersonId: mother });

  // ── Kinship is calculated from the person asked about, not from the central one ──
  const ancestors = await buildGenealogyContext('¿Quiénes son los bisabuelos de Marta Ocaña Soto?');
  assert.equal(ancestors.persona_central.nombre, 'Elena Soto Prado');
  const table = ancestors.parentescos_de_las_personas_consultadas.find((entry) => entry.persona === 'Marta Ocaña Soto');
  assert.deepEqual(table.ascendientes.find((entry) => entry.generacion === 3).personas.map((entry) => entry.nombre).sort(), ['Andrés Ocaña Ortiz', 'Clara Nieto Sanz'], 'both great-grandparents, in one generation');
  assert.ok(table.ascendientes[2].personas.every((entry) => entry.rama === 'paternal'), 'each ancestor says which side they are on');
  const recordOf = (context, name) => context.personas.find((entry) => entry.nombre === name);
  const parentLink = recordOf(ancestors, 'Tomás Ocaña Nieto').padres.find((entry) => entry.nombre === 'Andrés Ocaña Ortiz');
  const childLink = recordOf(ancestors, 'Andrés Ocaña Ortiz').hijos[0];
  assert.deepEqual([parentLink.certeza, childLink.certeza], ['probable', 'probable'], 'both ends of a link say how certain it is');
  assert.deepEqual([parentLink.nota, childLink.nota].filter(Boolean), ['Probable: falta la partida.'], 'its note is written once');
  assert.equal(recordOf(ancestors, 'Marta Ocaña Soto').padres[0].certeza, undefined, 'a link without a note has no degree');

  // ── People around the one asked about carry their kinship with one another ──
  const aunt = person('Nora Ocaña Campos', 'female');
  const cousin = person('Irene Lara Ocaña', 'female');
  const halfUncle = person('Óscar Ocaña Rubio', 'male');
  const otherGrandmother = person('Sara Rubio Paz', 'female');
  link(grandfather, aunt); link(grandmother, aunt); link(aunt, cousin); link(grandfather, halfUncle); link(otherGrandmother, halfUncle);
  relations.addRelationship(father, mother, 'spouse', 'user_asserted', null, 'Documentado: libro de familia.');
  const family = await buildGenealogyContext('¿Quién es Marta Ocaña Soto?');
  const auntRecord = recordOf(family, 'Nora Ocaña Campos');
  assert.deepEqual(auntRecord.hijos.map((entry) => entry.nombre), ['Irene Lara Ocaña']);
  assert.deepEqual(Object.fromEntries(auntRecord.hermanos.map((entry) => [entry.nombre, !!entry.un_solo_progenitor_en_comun])),
    { 'Pablo Ocaña Campos': false, 'Óscar Ocaña Rubio': true }, 'siblings follow from the parents they share');
  assert.equal(recordOf(family, 'Irene Lara Ocaña').otros_parentescos.find((entry) => entry.nombre === 'Pablo Ocaña Campos').parentesco, 'Tío materno');
  assert.ok(!auntRecord.otros_parentescos.some((entry) => entry.nombre === 'Irene Lara Ocaña'), 'a direct link is not repeated as another kinship');

  const kinTable = family.parentescos_de_las_personas_consultadas[0];
  assert.deepEqual(kinTable.otros_parientes.find((entry) => entry.rama === 'paternal').personas.filter((entry) => /^Tí/.test(entry.parentesco)).map((entry) => entry.nombre).sort(),
    ['Nora Ocaña Campos', 'Óscar Ocaña Rubio'], 'relatives are listed by side of the family');

  // ── Two people with one name stay apart, and keep their id between questions ──
  const namesake = person('Pablo Ocaña Campos', 'male', 'Homónimo: carpintero, sin relación conocida.');
  const twins = (await buildGenealogyContext('¿Quién fue Pablo Ocaña Campos?')).personas.filter((entry) => entry.nombre === 'Pablo Ocaña Campos');
  assert.equal(new Set(twins.map((entry) => entry.id)).size, 2);
  const fatherId = recordOf(family, 'Marta Ocaña Soto').padres.find((entry) => entry.nombre === 'Pablo Ocaña Campos').id;
  assert.equal(twins.find((entry) => entry.hijos)?.id, fatherId, 'the link names the one who is the father');
  assert.match(twins.find((entry) => entry.id !== fatherId).notas, /Homónimo/);
  entities.deletePerson(namesake);

  // ── Notes, event notes and the sources behind an event ──
  const register = archive.createItem({ title: 'Padrón municipal de 1915', kind: 'text', docType: 'census', extractedText: page });
  archive.linkItemPerson(register.itemId, greatGrandfather);
  const census = entities.createEvent({ type: 'census', label: 'Padrón de 1915: calle Larga, 7', date: '1915', notes: 'Hogar 112, con su mujer.', participants: [{ personId: greatGrandfather, role: 'principal' }] });
  entities.addRecordEvidence({ targetKind: 'event', targetId: census.eventId, nodusId: register.itemId, sourceKind: 'archive', quote: 'Hogar 112' });
  const age = await buildGenealogyContext('¿Qué edad tenía Andrés Ocaña Ortiz en 1915?');
  assert.match(age.personas[0].notas, /41 años/, 'the person asked about comes first, with their notes');
  const event = age.personas[0].eventos.find((entry) => entry.etiqueta === 'Padrón de 1915: calle Larga, 7');
  assert.equal(event.notas, 'Hogar 112, con su mujer.');
  assert.deepEqual(event.fuentes, [{ documento: 'Padrón municipal de 1915', cita: 'Hogar 112' }]);

  const wedding = entities.createEvent({ type: 'marriage', label: 'Boda en 1873', date: '1873', notes: 'Testigo: un vecino.', participants: [{ personId: greatGrandfather, role: 'principal' }, { personId: greatGrandmother, role: 'principal' }] });
  const couple = await buildGenealogyContext('¿Cuándo se casó Andrés Ocaña Ortiz?');
  const weddings = ['Andrés Ocaña Ortiz', 'Clara Nieto Sanz'].map((name) => recordOf(couple, name).eventos.find((entry) => entry.etiqueta === wedding.label));
  assert.equal(weddings[0].id, weddings[1].id, 'a shared event is in both records');
  assert.deepEqual(weddings.map((entry) => entry.notas), ['Testigo: un vecino.', undefined], 'and told in full in the first');
  entities.createEvent({ type: 'other', label: 'Expediente 12', date: '1890', participants: [{ personId: greatGrandfather, role: 'principal' }, { personId: grandfather, role: 'principal' }] });
  const file = (await buildGenealogyContext('¿Qué dice el expediente 12?')).personas.flatMap((entry) => entry.eventos ?? [])
    .find((entry) => entry.etiqueta === 'Expediente 12' && entry.participantes);
  assert.equal(file.parentesco_entre_ellos.length, 1);
  const { persona: who1, parentesco, de: who2 } = file.parentesco_entre_ellos[0];
  assert.ok(['Andrés Ocaña Ortiz Padre Tomás Ocaña Nieto', 'Tomás Ocaña Nieto Hijo Andrés Ocaña Ortiz'].includes(`${who1} ${parentesco} ${who2}`), 'an event says what the people in it are to each other');
  entities.createEvent({ type: 'other', label: 'Riada de 1891', date: '1891', participants: [] });
  assert.ok((await buildGenealogyContext('¿Qué pasó en la riada?')).eventos_sin_ficha.some((entry) => entry.etiqueta === 'Riada de 1891'), 'an event of nobody is not lost');

  // ── A follow-up that names nobody keeps the subject of the conversation ──
  const orphan = await buildGenealogyContext('¿Y dónde vivía?');
  assert.deepEqual(orphan.parentescos_de_las_personas_consultadas, []);
  const followUp = await buildGenealogyContext('¿Y dónde vivía?', 'es', { earlierQuestions: ['¿Quién fue Andrés Ocaña Ortiz?', '¿Qué oficio tenía?'] });
  assert.equal(followUp.parentescos_de_las_personas_consultadas[0].persona, 'Andrés Ocaña Ortiz');
  assert.equal(followUp.personas[0].nombre, 'Andrés Ocaña Ortiz');

  // ── Documents that do not fit with their text are still named ──
  for (let i = 1; i <= 30; i += 1) {
    const item = archive.createItem({ title: `Recibo ${i}`, kind: 'text', extractedText: `Recibo número ${i} a nombre de Andrés Ocaña Ortiz. ${'x '.repeat(400)}` });
    archive.linkItemPerson(item.itemId, greatGrandfather);
  }
  const documents = await buildGenealogyContext('¿Qué documentos hay sobre Andrés Ocaña Ortiz?');
  const titles = [...documents.documentos.map((entry) => entry.titulo), ...documents.otros_documentos];
  assert.equal(new Set(titles).size, 31);
  assert.equal(titles.length, 31, 'no document is listed twice');

  // ── A question that names nobody sees the gist of everyone's notes ──
  const crowd = Array.from({ length: 120 }, (_, i) => person(`Vecina Letra${i} Final${i}`, 'female', `Emigró en el vapor ${i}. ${'Detalle de archivo. '.repeat(60)}`));
  const gist = await buildGenealogyContext('¿Quién se marchó al extranjero?');
  const told = crowd.map((_, i) => gist.personas.find((entry) => entry.nombre === `Vecina Letra${i} Final${i}`));
  assert.ok(told.every((entry, i) => (entry.notas ?? entry.extracto_de_notas).startsWith(`Emigró en el vapor ${i}.`)));
  assert.ok(told.some((entry) => entry.extracto_de_notas) && told.every((entry) => !entry.notas?.endsWith('…')), 'and a cut note is named as an excerpt');
  crowd.forEach((id) => entities.deletePerson(id));

  // ── As many notes as fit go whole: the fact is often in their last line ──
  const village = Array.from({ length: 60 }, (_, i) => person(`Aldeana Nombre${i} Cierre${i}`, 'female', `Vecina de la villa. ${'Detalle de archivo. '.repeat(30)}Viajó en el barco ${i}.`));
  const whole = await buildGenealogyContext('¿Quién se marchó al extranjero?');
  assert.ok(village.every((_, i) => recordOf(whole, `Aldeana Nombre${i} Cierre${i}`).notas?.endsWith(`Viajó en el barco ${i}.`)));

  // ── A document that answers the question brings the people linked to it ──
  const sailor = person('Simón Faro Lindo', 'male');
  const logbook = archive.createItem({ title: 'Cuaderno azul', kind: 'text', extractedText: 'Se salvó del naufragio a nado.' });
  archive.linkItemPerson(logbook.itemId, sailor);
  const shipwreck = await buildGenealogyContext('¿Hubo algún naufragio?', 'es', { maxChars: 12_000 });
  assert.ok(shipwreck.resumen.personas_incluidas < shipwreck.resumen.personas, 'not everyone fits here');
  assert.ok(recordOf(shipwreck, 'Simón Faro Lindo'), 'by a word they share');
  assert.ok(!recordOf(await buildGenealogyContext('¿Quién perdió su nave?', 'es', { maxChars: 12_000 }), 'Simón Faro Lindo'));
  archive.setItemEmbedding(logbook.itemId, [1, 0, 0], 'openrouter', 'test-model', 'h1');
  aiClient.embedQuery = async () => [1, 0, 0];
  assert.ok(recordOf(await buildGenealogyContext('¿Quién perdió su nave?', 'es', { maxChars: 12_000 }), 'Simón Faro Lindo'), 'or by its meaning, when the archive is indexed');
  aiClient.embedQuery = async () => null;

  // ── A small window gets a small context, still about the question ──
  for (let i = 1; i <= 200; i += 1) person(`Vecino Número${i} Apellido${i}`, 'male', 'Sin relación. '.repeat(40));
  const small = await buildGenealogyContext('¿Qué edad tenía Andrés Ocaña Ortiz en 1915?', 'es', { maxChars: 6_000 });
  assert.ok(JSON.stringify(small).length < 7_000, `${JSON.stringify(small).length} characters for a budget of 6000`);
  assert.equal(small.personas[0].nombre, 'Andrés Ocaña Ortiz');
  assert.match(small.personas[0].notas, /41 años/);
  assert.ok(small.resumen.personas_incluidas < small.resumen.personas, 'what was left out is counted');

  // Nodi's window: every ancestor is named even when their records do not fit.
  const line = [greatGrandfather];
  for (let i = 0; i < 2; i += 1) { const older = person(`Antepasado Remoto${i} Lejano${i}`, 'male'); link(older, line.at(-1)); line.push(older); }
  const nodi = await buildGenealogyContext('¿Quiénes son los antepasados de Marta Ocaña Soto?', 'es', { maxChars: 28_500 });
  assert.deepEqual(nodi.parentescos_de_las_personas_consultadas[0].ascendientes.map((entry) => entry.generacion), [1, 2, 3, 4, 5]);
  assert.ok(JSON.stringify(nodi).length < 30_000);

  // ── Whoever receives the records is told how to read them ──
  const { GENEALOGY_CONTEXT_RULES } = require(path.join(repoRoot, 'electron/ai/genealogyChatContext.ts'));
  const keys = new Set(JSON.stringify([ancestors, family, age, couple, documents, gist, file]).match(/"[a-z_]+":/g).map((key) => key.slice(1, -2)));
  for (const [, key] of GENEALOGY_CONTEXT_RULES.matchAll(/`([a-z_]+)(?:\[\]\.[a-z_]+)?`/g)) assert.ok(keys.has(key), `the rules explain ${key}, which the records do not have`);

  // ── Nodi is given the whole tree too, next to its documentation, and keeps the subject ──
  const { closeDb } = require(path.join(repoRoot, 'electron/db/database.ts'));
  const vaults = require(path.join(repoRoot, 'electron/vaults/vaultRegistry.ts'));
  const tree = vaults.createVault('Árbol de prueba', 'genealogy');
  closeDb();
  vaults.setActiveVault(tree.id);
  for (let i = 0; i < 110; i += 1) person(`Pariente Nombre${i} Cierre${i}`, 'male', `${'Detalle de archivo. '.repeat(35)}Viajó en el barco ${i}.`);
  const { streamNodiChat } = require(path.join(repoRoot, 'electron/ai/nodiChat.ts'));
  let prompt = '';
  aiClient.completeTextStream = async (options) => { prompt = options.user; return 'Hecho.'; };
  const ask = async (provider, ...questions) => {
    await streamNodiChat({
      messages: questions.flatMap((content, i) => [...(i ? [{ role: 'assistant', content: 'Hecho.' }] : []), { role: 'user', content }]),
      contexts: ['documentation', 'current_view', 'vault'],
      currentView: { viewId: 'tree', title: 'Árbol', text: 'Pantalla. '.repeat(1_100) },
      model: { provider, model: 'test-model' },
    }, () => undefined);
    const start = prompt.indexOf('{"vault":');
    return JSON.parse(prompt.slice(start, prompt.indexOf('\n</', start))).records;
  };
  const asked = await ask('openrouter', '¿Quién se marchó al extranjero?');
  assert.equal(asked.personas.filter((entry) => entry.notas?.includes('Viajó en el barco')).length, 110);
  assert.equal((await ask('openrouter', '¿Quién fue Pariente Nombre7 Cierre7?', '¿Y en qué barco viajó?')).personas[0].nombre, 'Pariente Nombre7 Cierre7');
  await ask('ollama', '¿Quién se marchó al extranjero?');
  assert.ok(prompt.length < 90_000, 'a local model is not sent more than its window holds');

  closeDb();
  console.log('Genealogy chat context test passed!');
} finally {
  await rm(root, { recursive: true, force: true });
}
