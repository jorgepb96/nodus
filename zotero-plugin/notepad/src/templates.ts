// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/** Starting structures for new notes and documents, in the interface language. */
import type { NativeBlock } from '@shared/blockNoteDocument';
import { newId } from './documents';
import { activeLang, type StringKey } from './strings';

type Spec = Array<[number, string] | string>;
const SPECS: Record<string, { label: StringKey; es: Spec; en: Spec }> = {
  reading: { label: 'tpl.reading', es: [[1, 'Ficha de lectura'], [2, 'Referencia'], [2, 'Tesis principal'], [2, 'Argumentos y evidencias'], [2, 'Conceptos clave'], [2, 'Citas destacadas'], [2, 'Valoración crítica'], [2, 'Relación con mi investigación']], en: [[1, 'Reading card'], [2, 'Reference'], [2, 'Main thesis'], [2, 'Arguments and evidence'], [2, 'Key concepts'], [2, 'Notable quotations'], [2, 'Critical assessment'], [2, 'Relevance to my research']] },
  article: { label: 'tpl.article', es: [[1, 'Título del artículo'], [2, 'Resumen'], [2, 'Introducción'], [2, 'Estado de la cuestión'], [2, 'Metodología'], [2, 'Resultados'], [2, 'Discusión'], [2, 'Conclusiones']], en: [[1, 'Article title'], [2, 'Abstract'], [2, 'Introduction'], [2, 'Literature review'], [2, 'Methodology'], [2, 'Results'], [2, 'Discussion'], [2, 'Conclusions']] },
  chapter: { label: 'tpl.chapter', es: [[1, 'Capítulo'], [2, 'Introducción'], [2, 'Primera sección'], [2, 'Segunda sección'], [2, 'Recapitulación']], en: [[1, 'Chapter'], [2, 'Introduction'], [2, 'First section'], [2, 'Second section'], [2, 'Summary']] },
  review: { label: 'tpl.review', es: [[1, 'Reseña'], [2, 'Datos de la obra'], [2, 'Contenido'], [2, 'Aportaciones'], [2, 'Limitaciones'], [2, 'Valoración final']], en: [[1, 'Review'], [2, 'About the work'], [2, 'Contents'], [2, 'Contributions'], [2, 'Limitations'], [2, 'Overall assessment']] },
  project: { label: 'tpl.project', es: [[1, 'Proyecto de investigación'], [2, 'Pregunta de investigación'], [2, 'Objetivos'], [2, 'Hipótesis'], [2, 'Marco teórico'], [2, 'Fuentes y método'], [2, 'Cronograma'], [2, 'Bibliografía preliminar']], en: [[1, 'Research project'], [2, 'Research question'], [2, 'Objectives'], [2, 'Hypotheses'], [2, 'Theoretical framework'], [2, 'Sources and method'], [2, 'Timeline'], [2, 'Preliminary bibliography']] },
};
export const TEMPLATES = Object.entries(SPECS).map(([id, spec]) => ({ id, label: spec.label }));

export function templateBlocks(id: string): NativeBlock[] {
  const spec = SPECS[id];
  if (!spec) return [];
  const out: NativeBlock[] = [];
  for (const entry of spec[activeLang()]) {
    if (Array.isArray(entry)) {
      out.push({ id: newId(), type: 'heading', props: { level: entry[0] }, content: [{ type: 'text', text: entry[1], styles: {} }], children: [] });
      if (entry[0] > 1) out.push({ id: newId(), type: 'paragraph', props: {}, content: [], children: [] });
    } else out.push({ id: newId(), type: 'paragraph', props: {}, content: [{ type: 'text', text: entry, styles: {} }], children: [] });
  }
  return out;
}
