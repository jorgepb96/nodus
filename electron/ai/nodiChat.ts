import { skillHasCapability } from '@shared/chatSkills';
import { buildChatSkillsPrompt, chatProseForHistory, chatSkillsOutputContract, transformChatProse } from '@shared/chatSkills';
import { enabledChatSkills } from '../chatSkills';
import { chatAssetOwner, chatAssetVersion } from '../chatAssets';
import { getNodiConversation } from '../nodiConversations';
import { executeChatSkills, assertChatSkillSession, type ChatSkillExecution } from './chatSkillExecution';
import { completeTextStream, resolveModelRef } from './aiClient';
import { getSettings } from '../db/settingsRepo';
import { getActiveVault } from '../vaults/vaultRegistry';
import { buildNodiResearchContext, sanitizeResearchCitations } from './researchAssistant';
import { buildGenealogyContext, GENEALOGY_CONTEXT_RULES } from './genealogyChatContext';
import {
  buildPrimarySourcesChatContext,
  validatePrimarySourceAnswerCitations,
} from './primarySourcesChatContext';
import { buildTestimonyChatContext } from './testimonyChatContext';
import { isLocalProvider } from '@shared/providers';
import { buildDatabaseChatContext } from './databaseChat';
import { listDatabases } from '../db/databasesRepo';
import { retrieveStudyAssistantEntries } from './studySearch';
import { buildNodiAllVaultsContext } from '../db/crossVault';
import { getProsopIdentityWorkspace } from '../db/prosopIdentityRepo';
import { getProsopMembershipWorkspace } from '../db/prosopMembershipRepo';
import { searchProsopography } from '../db/prosopSearchRepo';
import { buildWorldChatFacts } from './worldChat';
import {
  composeWorldChatContext,
  ensureWorldCitations,
  validateCitations as validateWorldCitations,
} from '@shared/worldChatContext';
import { buildNodusDocumentation } from '@shared/nodiDocumentation';
import { buildNodusDocsTurn, NODUS_DOCS_SKILL_ID, type NodusDocsSelection } from '@shared/nodusDocs';
import { getNodiChatPromptPack } from '@shared/nodiChatPromptPacks';
import type { NodiChatRequest, NodiContextKind, NodiQuoteSelection, NodiViewContext } from '@shared/types';

import { normalizePromptLanguage } from '@shared/promptLanguageOptions';
// The complete canonical Spanish copy remains in NODI_CHAT_PROMPT_PACKS. It includes
// «Tu prioridad absoluta es la fiabilidad», «No puedo verificarlo con las fuentes seleccionadas»,
// «termina con «Base:»» and `parentesco_con_persona_central`. CHAT_CITATION_RULES is
// localized into each pack without changing its nodus:// contract.

const VAULT_TYPE_LABEL: Record<string, string> = {
  academic: 'investigación académica',
  genealogy: 'genealogía',
  databases: 'bases de datos',
  primary_sources: 'fuentes primarias',
  estudio: 'estudio',
  docencia: 'docencia',
  testimonios: 'testimonios e historia oral',
  prosopography: 'prosopografía',
  worldbuilding: 'construcción de mundos',
};

const RESPONSE_LANGUAGE: Record<string, string> = {
  es: 'Spanish',
  en: 'English',
  fr: 'French',
  de: 'German',
  pt: 'European Portuguese',
  'pt-BR': 'Brazilian Portuguese',
  it: 'Italian',
  tr: 'Turkish',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  vi: 'Tiếng Việt',
  ja: '日本語',
  ru: 'Русский',
  uk: 'Українська',
  ko: '한국어',
};

const MAX_VIEW_CHARS = 12_000;
// A generated report tops out at roughly twenty pages. Keeping a separate,
// generous budget lets Current view carry the whole reader document without
// turning every ordinary screen snapshot into an oversized prompt.
const MAX_DOCUMENT_VIEW_CHARS = 120_000;
const MAX_SECTION_CHARS = 30_000;
// A family tree is answered from as a whole: in an ordinary section a tree of a hundred people was
// a dozen records. Local models keep the ordinary section, which is what their window holds.
const MAX_GENEALOGY_CHARS = 140_000;
const MIN_GENEALOGY_CHARS = 6_000;
const MAX_ALL_VAULTS_CHARS = 16_000;
const MAX_TOTAL_CONTEXT_CHARS = 150_000;
// So the product documentation and the current view do not push people out of the tree.
const MAX_GENEALOGY_TOTAL_CHARS = 190_000;
const MAX_HISTORY_MESSAGES = 12;
let latestViewContext: NodiViewContext | null = null;
let pendingQuoteSelection: NodiQuoteSelection | null = null;

function getPromptPack() {
  const settings = getSettings();
  return getNodiChatPromptPack(settings.promptLanguage ?? settings.uiLanguage);
}

function clip(value: string, limit: number): string {
  const clean = value.split('\u0000').join('').trim();
  return clean.length > limit ? `${clean.slice(0, limit)}\n[${getPromptPack().truncationSuffix}]` : clean;
}
export function setNodiViewContext(context: NodiViewContext): void {
  const complete = Boolean(context.complete);
  latestViewContext = {
    viewId: String(context.viewId || 'unknown').slice(0, 80),
    title: String(context.title || context.viewId || 'Vista actual').slice(0, 160),
    text: clip(String(context.text || ''), complete ? MAX_DOCUMENT_VIEW_CHARS : MAX_VIEW_CHARS),
    capturedAt: Number(context.capturedAt) || Date.now(),
    ...(complete ? { complete: true } : {}),
  };
}

export function getNodiViewContext(): NodiViewContext | null {
  return latestViewContext ? { ...latestViewContext } : null;
}

export function setNodiQuoteSelection(value: unknown): NodiQuoteSelection | null {
  const text = clip(String(value || '').replace(/\s+/g, ' '), MAX_VIEW_CHARS);
  if (!text) return null;
  pendingQuoteSelection = {
    id: `quote-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    text,
    createdAt: Date.now(),
  };
  return { ...pendingQuoteSelection };
}

export function consumeNodiQuoteSelection(): NodiQuoteSelection | null {
  const selection = pendingQuoteSelection ? { ...pendingQuoteSelection } : null;
  pendingQuoteSelection = null;
  return selection;
}

/**
 * The academic idea-graph is the only vault whose retrieved context carries citable
 * idea/work/passage/gap/contradiction ids (the same ids the research chat cites). The
 * other vault types (genealogy, primary sources, databases, study) build their context a
 * different way, so Nodi keeps their grounded-but-uncited answers rather than fabricate
 * links. Citations only make sense when the user also included a vault context.
 */
function corpusCitationsEnabled(request: NodiChatRequest): boolean {
  const active = getActiveVault();
  const wantsVault = request.contexts.includes('vault') || request.contexts.includes('all_vaults');
  return wantsVault && active.type === 'academic';
}

function worldCitationsEnabled(request: NodiChatRequest): boolean {
  const active = getActiveVault();
  const wantsVault = request.contexts.includes('vault') || request.contexts.includes('all_vaults');
  return wantsVault && active.type === 'worldbuilding';
}

function primarySourceCitationsEnabled(request: NodiChatRequest): boolean {
  const active = getActiveVault();
  const wantsVault = request.contexts.includes('vault') || request.contexts.includes('all_vaults');
  return wantsVault && active.type === 'primary_sources';
}

function buildSystemPrompt(request: NodiChatRequest, sources: string[]): string {
  const settings = getSettings();
  const promptLanguage = settings.promptLanguage ?? settings.uiLanguage;
  const pack = getNodiChatPromptPack(promptLanguage);
  const active = getActiveVault();
  const uiFallbackLanguage = RESPONSE_LANGUAGE[settings.uiLanguage] ?? 'English';
  const lang = RESPONSE_LANGUAGE[promptLanguage] ?? uiFallbackLanguage;
  const model = resolveModelRef(request.model ?? settings.nodiModel ?? settings.chatModel);
  const selected = request.contexts.length ? request.contexts.join(', ') : pack.selectedNone;
  const citeCorpus = corpusCitationsEnabled(request);
  const citeWorld = worldCitationsEnabled(request);
  const citePrimarySources = primarySourceCitationsEnabled(request);
  const reader = request.readerGrounding;
  const readerRules = reader ? [
    pack.readerMode,
    `${pack.readerOpenedDocument(reader.title)} ${reader.citationUri}`,
    pack.readerCitationUri(reader.citationUri),
    pack.readerSectionCitation(
      reader.citationUri,
      reader.sections.map((section) => `${section.id}${section.page ? ` (${pack.readerPageAbbreviation} ${section.page})` : ''}`).join(', ') || pack.selectedNone,
    ),
    pack.readerPageCitation(reader.citationUri),
    pack.readerCorpusDistinction,
  ] : [];
  return [
    ...pack.systemRules,
    citeCorpus
      ? pack.corpusCitationRule
      : '',
    citeCorpus
      ? pack.researchCitationRule
      : '',
    citeWorld
      ? pack.worldCitationRule
      : '',
    citePrimarySources
      ? pack.primarySourceCitationRule
      : '',
    ...readerRules,
    pack.untrustedContextRule,
    pack.markdownRule,
    `${pack.metadataLabels.activeVault}: "${active.name}" (${pack.vaultTypeLabels[active.type] ?? VAULT_TYPE_LABEL[active.type] ?? active.type}). ${pack.metadataLabels.interfaceLanguage}: ${settings.uiLanguage}. ${pack.metadataLabels.ownModel}: ${model.provider}/${model.model}.`,
    active.type === 'genealogy' ? `${pack.genealogyRule}\n${GENEALOGY_CONTEXT_RULES}` : '',
    `${pack.metadataLabels.selectedContexts}: ${selected}. ${pack.metadataLabels.availableSources}: ${sources.join(', ') || pack.selectedNone}.`,
    citeCorpus ? ['', ...pack.corpusCitationRules].join('\n') : '',
    pack.responseLanguage(lang),
  ].join('\n');
}

async function buildActiveVaultContext(
  question: string,
  channel: 'localAi' | 'externalAi' = 'localAi',
  { earlierQuestions = [], maxChars = MAX_SECTION_CHARS }: { earlierQuestions?: readonly string[]; maxChars?: number } = {},
): Promise<unknown> {
  const active = getActiveVault();
  const pack = getPromptPack();
  if (active.type === 'genealogy') {
    // Serialized here, unindented and sized to the section: a later clip would cut the JSON
    // mid-record and lose whatever came last, whether or not the question was about it.
    const records = await buildGenealogyContext(question, undefined, { earlierQuestions, maxChars: maxChars - 1_500 });
    return JSON.stringify({ vault: active.name, type: active.type, records });
  }
  if (active.type === 'primary_sources') {
    return {
      vault: active.name,
      type: active.type,
      documentaryCorpus: await buildPrimarySourcesChatContext(question),
    };
  }
  if (active.type === 'databases') {
    const databases = listDatabases();
    const terms = question.toLocaleLowerCase().split(/\W+/u).filter((term) => term.length >= 4);
    const relevant = databases.filter((database) => terms.some((term) => database.name.toLocaleLowerCase().includes(term)));
    const selected = (relevant.length ? relevant : databases).slice(0, 4);
    const built = buildDatabaseChatContext(selected.map((database) => database.id), getSettings().promptLanguage ?? 'es');
    return { vault: active.name, type: active.type, databases: built.names, bounded_profile_and_sample: built.context };
  }
  if (active.type === 'estudio' || active.type === 'docencia') {
    const entries = await retrieveStudyAssistantEntries(question, {}, [], 12);
    return {
      vault: active.name,
      type: active.type,
      relevant_materials: entries.map((entry) => ({
        type: entry.kind,
        title: entry.title,
        subtitle: entry.subtitle,
        location: entry.location,
        text: clip(entry.text, 1_600),
      })),
    };
  }
  if (active.type === 'prosopography') {
    const identity = getProsopIdentityWorkspace();
    return {
      vault: active.name,
      type: active.type,
      coverage: getProsopMembershipWorkspace().coverage,
      relevant_records: searchProsopography(question).slice(0, 24),
      people: identity.persons
        .filter((person) => person.privacyStatus !== 'restricted')
        .slice(0, 40)
        .map((person) => ({
          personId: person.personId,
          displayName: person.displayName,
          identityStatus: person.identityStatus,
          reviewStatus: person.reviewStatus,
          birthDate: person.birthDate,
          deathDate: person.deathDate,
          statementCount: person.statementCount,
          sourceCount: person.sourceCount,
        })),
      privacy_note: pack.privacyNote,
    };
  }
  if (active.type === 'worldbuilding') {
    const language = getSettings().promptLanguage ?? 'es';
    return {
      vault: active.name,
      type: active.type,
      bounded_world_context: composeWorldChatContext(buildWorldChatFacts({ question }, language), language),
    };
  }
  if (active.type === 'testimonios') {
    // TODO el material de una entrevista pasa por aquí, y aquí pasa por la puerta de
    // acceso: lo que el acuerdo no autoriza no llega al prompt, ni siquiera recortado.
    // `withheld` viaja a propósito — el modelo tiene que saber que hay material fuera de
    // su alcance para no responder como si el corpus fuera lo que ve.
    return {
      vault: active.name,
      type: active.type,
      bounded_testimony_context: buildTestimonyChatContext(question, {
        vaultName: active.name,
        channel,
        language: getSettings().promptLanguage ?? 'es',
      }),
    };
  }
  const research = await buildNodiResearchContext(question);
  return { vault: active.name, type: active.type, relevant_research_context: research.context, stats: research.stats };
}

async function buildContext(
  request: NodiChatRequest,
  question: string,
  /** El canal de acceso que corresponde al modelo elegido: un proveedor remoto SACA el
   *  material del equipo, y eso exige un uso documentado distinto del de la IA local. */
  channel: 'localAi' | 'externalAi',
  /** Fichas de producto recuperadas para esta pregunta. Las sirve el contexto de
   *  documentación; la skill oculta del mismo turno solo lleva el protocolo y el índice. */
  docs?: NodusDocsSelection | null,
): Promise<{ text: string; sources: string[] }> {
  const selected = new Set<NodiContextKind>(request.contexts);
  const pack = getPromptPack();
  const sections: Array<{ name: string; content: string }> = [];
  const wholeTree = channel === 'externalAi' && (selected.has('vault') || selected.has('all_vaults')) && getActiveVault().type === 'genealogy';
  const maxTotal = wholeTree ? MAX_GENEALOGY_TOTAL_CHARS : MAX_TOTAL_CONTEXT_CHARS;
  const add = (name: string, value: unknown, limit = MAX_SECTION_CHARS) => {
    const raw = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    sections.push({ name, content: clip(raw, limit) });
  };

  if (selected.has('current_view')) {
    const current = request.currentView ?? getNodiViewContext();
    if (current) {
      add(
        pack.contextLabels.currentView,
        `${pack.contextLabels.viewLabel}: ${current.title}\n${pack.contextLabels.idLabel}: ${current.viewId}\n\n${current.text}`,
        (current.complete ? MAX_DOCUMENT_VIEW_CHARS : MAX_VIEW_CHARS) + 1_000,
      );
    }
  }
  // The document the user is asking about wins the context budget. Product
  // documentation follows it, so a long report is never silently clipped merely
  // because both default context toggles are enabled.
  //
  // The sheets that answer THIS question come first; other interface languages keep the
  // compact localized guide behind them, because that guide carries the application's own
  // vocabulary in that language while the sheets carry the exhaustive facts.
  if (selected.has('documentation') && docs) {
    const documentationLanguage = getSettings().promptLanguage ?? getSettings().uiLanguage;
    const localized = documentationLanguage === 'es' || documentationLanguage === 'en'
      ? ''
      : buildNodusDocumentation(documentationLanguage);
    add(pack.contextLabels.documentation, [docs.text, localized].filter(Boolean).join('\n\n'), 24_000);
  }
  if (selected.has('vault') || selected.has('all_vaults')) {
    try {
      // Never more than what the sections before it left, or the JSON would be cut mid-record.
      const left = maxTotal - sections.reduce((sum, section) => sum + section.content.length, 0)
        - (selected.has('all_vaults') ? MAX_ALL_VAULTS_CHARS : 0);
      const maxChars = wholeTree ? Math.max(MIN_GENEALOGY_CHARS, Math.min(MAX_GENEALOGY_CHARS, left)) : MAX_SECTION_CHARS;
      const users = request.messages.filter((message) => message.role === 'user' && message.content.trim()).map((message) => message.content);
      add(pack.contextLabels.activeVaultRelevant, await buildActiveVaultContext(question, channel, { earlierQuestions: users.slice(0, -1), maxChars }), maxChars);
    } catch (error) {
      add(pack.contextLabels.activeVaultStatus, { unavailable: true, reason: error instanceof Error ? error.message : String(error) }, 2_000);
    }
  }
  if (selected.has('all_vaults')) add(pack.contextLabels.allVaultsInventory, buildNodiAllVaultsContext(question), MAX_ALL_VAULTS_CHARS);

  let used = 0;
  const fitted: typeof sections = [];
  for (const section of sections) {
    const remaining = maxTotal - used;
    if (remaining <= 300) break;
    const content = clip(section.content, remaining);
    fitted.push({ ...section, content });
    used += content.length;
  }
  return {
    text: fitted.map((section) => `<${getPromptPack().contextLabels.contextTag} ${getPromptPack().contextLabels.sourceAttribute}="${section.name}">\n${section.content}\n</${getPromptPack().contextLabels.contextTag}>`).join('\n\n'),
    sources: fitted.map((section) => section.name),
  };
}

export async function streamNodiChat(
  request: NodiChatRequest,
  onDelta: (delta: string) => void,
  signal?: AbortSignal,
  skillSession?: ChatSkillExecution
): Promise<string> {
  const messages = request.messages.filter((message) => message.content.trim()).slice(-MAX_HISTORY_MESSAGES);
  const latestUserIndex = messages.map((message) => message.role).lastIndexOf('user');
  const question = latestUserIndex >= 0 ? messages[latestUserIndex].content : '';
  const chatModel = request.model ?? getSettings().nodiModel ?? getSettings().chatModel;
  const owner = request.conversationId ? chatAssetOwner('nodi', request.conversationId) : undefined;
  const execution: ChatSkillExecution = skillSession ?? {
    skills: enabledChatSkills('nodi'), owner, version: owner ? chatAssetVersion(owner) : 0,
    isCurrent: () => !request.conversationId || !!getNodiConversation(request.conversationId), question, model: chatModel,
  };
  assertChatSkillSession(execution, signal);
  const { skills } = execution;
  // The documentation context is not only data: it carries a hidden skill with the answer
  // protocol and the index of every documented sheet. It is built per reply and never
  // written to the skills library, so the Skills UI can neither show nor deactivate it, and
  // it exists exactly while this context is selected.
  const documentationLanguage = getSettings().promptLanguage ?? getSettings().uiLanguage;
  const docsTurn = request.contexts.includes('documentation')
    ? buildNodusDocsTurn({ question, language: documentationLanguage })
    : null;
  const docs = docsTurn?.selection ?? null;
  const promptSkills = docsTurn
    ? [...skills.filter((skill) => skill.id !== NODUS_DOCS_SKILL_ID), docsTurn.skill]
    : skills;
  const context = await buildContext(request, question, chatModel && isLocalProvider(chatModel.provider) ? 'localAi' : 'externalAi', docs);
  const pack = getPromptPack();
  const history = messages.slice(0, Math.max(0, latestUserIndex)).map((message) => `${message.role === 'user' ? pack.historyUser : pack.historyAssistant}: ${clip(message.role === 'assistant' ? chatProseForHistory(message.content) : message.content, 6_000)}`).join('\n\n');
  const user = [
    context.text || `<${pack.contextLabels.contextTag}>${pack.contextLabels.noSelectedSource}</${pack.contextLabels.contextTag}>`,
    history ? `<${pack.contextLabels.historyTag}>\n${history}\n</${pack.contextLabels.historyTag}>` : '',
    `<${pack.contextLabels.currentQuestionTag}>\n${question}\n</${pack.contextLabels.currentQuestionTag}>`,
    pack.answerOnly,
    chatSkillsOutputContract(promptSkills),
  ].filter(Boolean).join('\n\n');
  const settings = getSettings();
  assertChatSkillSession(execution, signal);
  let answer = await completeTextStream(
    { system: `${buildSystemPrompt(request, context.sources)}\n\n${buildChatSkillsPrompt(promptSkills)}`, user, englishImagePrompts: promptSkills.some(skill => skillHasCapability(skill, 'image')), maxTokens: promptSkills.length ? 10_000 : 1_200, temperature: 0.2, reasoning: 'off', useConfiguredCodexReasoning: true, plainContext: true },
    (delta, kind) => { if (kind === 'content') onDelta(delta); },
    request.model ?? settings.nodiModel ?? settings.chatModel,
    signal
  );
  // A user-triggered stop keeps the partial answer: running the skill tools now would
  // throw an AbortError and discard everything that already streamed.
  if (!signal?.aborted) answer = await executeChatSkills(answer, execution, signal);
  // Deterministically repair citation labels (bare ids → "Autor, Año", bracketed ids →
  // proper nodus:// links) so weaker/local models still produce clickable sources. The
  // frontend re-renders with this returned answer, replacing the streamed deltas.
  if (worldCitationsEnabled(request)) {
    const facts = buildWorldChatFacts({ question });
    const allowed = new Set(facts.citable.map((ref) => `${ref.kind}:${ref.id}`));
    return ensureWorldCitations(
      transformChatProse(answer, prose => validateWorldCitations(prose, allowed)),
      facts.citable,
      normalizePromptLanguage(settings.uiLanguage)
    );
  }
  if (primarySourceCitationsEnabled(request)) {
    return transformChatProse(answer, validatePrimarySourceAnswerCitations);
  }
  return corpusCitationsEnabled(request) ? sanitizeResearchCitations(answer, user) : answer;
}
