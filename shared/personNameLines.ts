/**
 * A person's display name split for a two-line label: given name or names on the first
 * line, surnames on the second. Persons keep a single `displayName`, so the split is a
 * reading of that string, tuned to Spanish and Portuguese naming:
 *
 * - "Surnames, Given" (a comma) is explicit and always wins.
 * - Particles stay with the word they introduce: "María del Carmen", "de la Torre".
 * - Two words: given + surname. Three or more: the last two are surnames, unless the
 *   second word is a common given name ("Juan José García" → "Juan José" / "García").
 */
export interface PersonNameLines {
  given: string;
  surnames: string;
}

const PARTICLES = new Set([
  'de', 'del', 'la', 'las', 'los', 'y', 'i', 'e', 'da', 'das', 'do', 'dos', 'di', 'du', 'des',
  'van', 'von', 'der', 'den', 'ter', 'le', 'lo', 'san', 'santa', 'bin', 'ibn', 'al', 'el',
]);

/**
 * Given names that, as the second word of a three-word name, mean a compound given name.
 * Only names that are rarely surnames: "Martín", "Vicente" or "Lorenzo" stay out.
 */
const COMPOUND_GIVEN = new Set([
  'josé', 'jose', 'maría', 'maria', 'juan', 'luis', 'ana', 'carlos', 'antonio', 'manuel',
  'francisco', 'javier', 'jesús', 'jesus', 'ángel', 'angel', 'miguel', 'pablo', 'ignacio',
  'rafael', 'fernando', 'ramón', 'ramon', 'joaquín', 'joaquin', 'agustín', 'agustin', 'alberto',
  'alejandro', 'eduardo', 'enrique', 'emilio', 'felipe', 'mariano', 'andrés', 'andres', 'tomás',
  'tomas', 'pedro', 'carmen', 'pilar', 'teresa', 'dolores', 'rosa', 'isabel', 'elena', 'lucía',
  'lucia', 'josefa', 'mercedes', 'concepción', 'concepcion', 'inés', 'ines', 'cristina',
  'victoria', 'amparo', 'remedios', 'asunción', 'asuncion', 'consuelo', 'encarnación',
  'encarnacion', 'antonia', 'francisca', 'manuela', 'juana', 'luisa', 'eugenia', 'paz', 'luz',
  'josep', 'joan', 'jordi', 'joão', 'joao', 'jacinto', 'gabriel', 'alfonso',
]);

/** Words, with each run of particles glued to the word it introduces. */
function nameUnits(text: string): string[] {
  const words = text.split(' ');
  const units: string[] = [];
  let pending: string[] = [];
  for (const word of words) {
    pending.push(word);
    if (PARTICLES.has(word.toLowerCase())) continue;
    units.push(pending.join(' '));
    pending = [];
  }
  // Trailing particles ("Juan de") belong to the last word they follow.
  if (pending.length) {
    if (units.length) units[units.length - 1] += ` ${pending.join(' ')}`;
    else units.push(pending.join(' '));
  }
  return units;
}

export function splitPersonName(displayName: string): PersonNameLines {
  const text = displayName.replace(/\s+/g, ' ').trim();
  const comma = text.indexOf(',');
  if (comma > 0 && comma < text.length - 1) {
    const surnames = text.slice(0, comma).trim();
    const given = text.slice(comma + 1).trim();
    if (surnames && given) return { given, surnames };
  }
  const units = nameUnits(text.replace(/,/g, '').trim());
  if (units.length <= 1) return { given: units[0] ?? '', surnames: '' };
  let surnameCount = units.length === 2 ? 1 : 2;
  if (units.length === 3 && COMPOUND_GIVEN.has(units[1].toLowerCase())) surnameCount = 1;
  return {
    given: units.slice(0, units.length - surnameCount).join(' '),
    surnames: units.slice(units.length - surnameCount).join(' '),
  };
}

/** Shortens a label to `max` characters with an ellipsis. */
export function clipNameLine(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
