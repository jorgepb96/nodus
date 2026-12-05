/* Nodus for Zotero — Reading Notes.
 *
 * A visual, editable view of the annotations of the document open in the reader. The
 * source of truth is always Zotero: every card is one native annotation item of the open
 * attachment, and every edit (comment, tags, colour, delete) is written to that item and
 * saved with Zotero's own transaction API. There is no Nodus database, no copy and no
 * sync layer; annotations made before the plugin was installed are simply read from
 * Zotero, and uninstalling the plugin leaves every annotation untouched.
 *
 * The PDF export is the Annotation Center's report (`previewAnnotationReport`), so both
 * tools produce the same professional document from the same rows.
 *
 * This module only touches the DOM and receives `Zotero` from the sidebar, so its pure
 * filtering/sorting/grouping helpers can be unit-tested outside Zotero.
 */
import {
  COLORS, annotationSort, collectDocumentAnnotations, filterAnnotations,
} from "./annotation-data.sys.mjs";
import { annotationStrings } from "./annotation-strings.sys.mjs";
import { previewAnnotationReport } from "./annotation-report.sys.mjs";
import {
  annotationImageLoader, createRichEditor, element, hexToRgba, openAnnotation, renderComment, swatch,
} from "./annotation-shared.sys.mjs";

const COLOR_KEYS = Object.keys(COLORS);
const GROUP_MODES = ["none", "page", "date", "color", "heading"];
const SORT_MODES = ["page", "date", "color", "heading"];

const STRINGS = {
  en: {
    title: "Reading Notes", subtitle: "Your personal annotations",
    search: "Search comments, highlights, tags…", searchAria: "Search reading notes",
    all: "All annotations", withComments: "With comments", withoutComments: "Without comments",
    colors: "Filter by color", allColors: "All",
    count: "{n} annotations", countOne: "1 annotation", countOf: "{shown} of {total} annotations",
    sort: "Sort by", sortPage: "Page order", sortDate: "Newest first", sortColor: "Color", sortHeading: "Document heading",
    group: "Group by", groupNone: "No grouping", groupPage: "Page", groupDate: "Date", groupColor: "Color", groupHeading: "Document heading",
    compact: "Compact view", expanded: "Expanded view", hideOriginals: "Hide the highlighted text", showOriginals: "Show the highlighted text",
    filters: "Filters", tags: "Tags", pages: "Pages", dates: "Dates", from: "From", to: "To", clear: "Clear filters",
    noTags: "No tags in this document yet.", noPages: "No pages to filter.",
    page: "Page {n}", noPage: "No page", noDate: "No date", unsectioned: "Unsectioned",
    original: "Highlighted text", commentLabel: "My comment", noComment: "No comment yet",
    editComment: "Edit comment", addComment: "Add a comment", save: "Save", cancel: "Cancel",
    delete: "Delete annotation", deleteConfirm: "Delete this annotation and its comment? This cannot be undone.",
    navigate: "Show in document", changeColor: "Change color",
    addTag: "Add tag", removeTag: "Remove tag {tag}", tagPlaceholder: "Tag…",
    loading: "Loading annotations…", empty: "No annotations yet. Select text in the reader and add a comment.",
    noResults: "No annotations match these filters.", noDocument: "Open a PDF, EPUB or web snapshot in Zotero to see its reading notes.",
    loadError: "Could not load the annotations.", saveError: "Could not save the change.", deleteError: "Could not delete the annotation.", openError: "Could not show this annotation in Zotero.",
    exportPdf: "Export PDF", exportHint: "Export the notes shown", preparing: "Preparing PDF preview…", saved: "PDF saved.",
    synced: "Synced with Zotero annotations",
    toCanvas: "Add to Research Canvas",
    toNotepad: "Add to Notepad",
    bold: "Bold", italic: "Italic", subscript: "Subscript", superscript: "Superscript", removeFormat: "Remove formatting",
    note: "Note", highlight: "Highlight", underline: "Underline", image: "Image", ink: "Drawing", text: "Text", other: "Annotation",
  },
  es: {
    title: "Notas de lectura", subtitle: "Tus anotaciones personales",
    search: "Buscar comentarios, fragmentos, etiquetas…", searchAria: "Buscar en las notas de lectura",
    all: "Todas las anotaciones", withComments: "Con comentario", withoutComments: "Sin comentario",
    colors: "Filtrar por color", allColors: "Todos",
    count: "{n} anotaciones", countOne: "1 anotación", countOf: "{shown} de {total} anotaciones",
    sort: "Ordenar por", sortPage: "Orden de página", sortDate: "Más recientes", sortColor: "Color", sortHeading: "Epígrafe del documento",
    group: "Agrupar por", groupNone: "Sin agrupar", groupPage: "Página", groupDate: "Fecha", groupColor: "Color", groupHeading: "Epígrafe del documento",
    compact: "Vista compacta", expanded: "Vista expandida", hideOriginals: "Ocultar el fragmento subrayado", showOriginals: "Mostrar el fragmento subrayado",
    filters: "Filtros", tags: "Etiquetas", pages: "Páginas", dates: "Fechas", from: "Desde", to: "Hasta", clear: "Borrar filtros",
    noTags: "Aún no hay etiquetas en este documento.", noPages: "No hay páginas que filtrar.",
    page: "Página {n}", noPage: "Sin página", noDate: "Sin fecha", unsectioned: "Sin epígrafe",
    original: "Fragmento subrayado", commentLabel: "Mi comentario", noComment: "Aún sin comentario",
    editComment: "Editar comentario", addComment: "Añadir un comentario", save: "Guardar", cancel: "Cancelar",
    delete: "Eliminar anotación", deleteConfirm: "¿Eliminar esta anotación y su comentario? No se puede deshacer.",
    navigate: "Ver en el documento", changeColor: "Cambiar color",
    addTag: "Añadir etiqueta", removeTag: "Quitar la etiqueta {tag}", tagPlaceholder: "Etiqueta…",
    loading: "Cargando anotaciones…", empty: "Aún no hay anotaciones. Selecciona texto en el lector y añade un comentario.",
    noResults: "Ninguna anotación coincide con estos filtros.", noDocument: "Abre un PDF, EPUB o página web guardada en Zotero para ver sus notas de lectura.",
    loadError: "No se pudieron cargar las anotaciones.", saveError: "No se pudo guardar el cambio.", deleteError: "No se pudo eliminar la anotación.", openError: "No se pudo mostrar esta anotación en Zotero.",
    exportPdf: "Exportar PDF", exportHint: "Exportar las notas mostradas", preparing: "Preparando la vista previa del PDF…", saved: "PDF guardado.",
    synced: "Sincronizado con las anotaciones de Zotero",
    toCanvas: "Añadir a Research Canvas",
    toNotepad: "Añadir al Cuaderno",
    bold: "Negrita", italic: "Cursiva", subscript: "Subíndice", superscript: "Superíndice", removeFormat: "Quitar formato",
    note: "Nota", highlight: "Resaltado", underline: "Subrayado", image: "Imagen", ink: "Dibujo", text: "Texto", other: "Anotación",
  },
};

export const READING_NOTES_STRINGS = STRINGS;

export function readingNotesStrings(language) {
  const table = STRINGS[language === "es" ? "es" : "en"];
  const number = new Intl.NumberFormat(language === "es" ? "es" : "en");
  return (key, values = {}) => String(table[key] ?? key).replace(/\{(\w+)\}/g, (_match, name) =>
    typeof values[name] === "number" ? number.format(values[name]) : values[name] ?? "");
}

function pageKey(row) {
  return row.page || (Number.isInteger(row.pageIndex) ? String(row.pageIndex + 1) : "");
}

function pageNumber(row) {
  return row.page || (Number.isInteger(row.pageIndex) ? String(row.pageIndex + 1) : "");
}

/** The Smart Outline heading that owns a page, if an outline is available. */
export function headingForRow(outline, row) {
  const entries = outline && Array.isArray(outline.entries) ? outline.entries : [];
  if (!entries.length || !Number.isInteger(Number(row.pageIndex))) return null;
  let found = -1;
  for (let i = 0; i < entries.length; i++) if (Number(entries[i].pageIndex) <= Number(row.pageIndex)) found = i;
  if (found < 0) return null;
  return { index: found, title: entries[found].title, level: entries[found].level };
}

const colorRank = (color) => {
  const index = COLOR_KEYS.indexOf(String(color || "").toLowerCase());
  return index < 0 ? COLOR_KEYS.length : index;
};

/** Page, date, colour or document heading: the orders Reading Notes offers. */
export function sortNotes(rows, sortBy, { language = "en", outline = null } = {}) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  const compare = new Intl.Collator(language, { numeric: true, sensitivity: "base" }).compare;
  const orders = annotationSort(language);
  const byPage = (a, b) => orders.pageSort(a, b) || compare(a.id, b.id);
  if (sortBy === "date") return list.sort(orders.newest);
  if (sortBy === "color") return list.sort((a, b) => colorRank(a.color) - colorRank(b.color) || byPage(a, b));
  if (sortBy === "heading") {
    const heading = (row) => {
      const found = headingForRow(outline, row);
      return found ? found.index : Infinity;
    };
    return list.sort((a, b) => heading(a) - heading(b) || byPage(a, b));
  }
  return list.sort(byPage);
}

/** Group the already-sorted rows; group headers are ordered by their own key. */
export function groupNotes(rows, groupBy, { language = "en", outline = null, colorLabel = (color) => color } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  if (!groupBy || groupBy === "none") return [{ key: "", label: "", rows: list, order: 0 }];
  const dateFormat = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" });
  const groups = new Map();
  for (const row of list) {
    let key, label, order;
    if (groupBy === "page") {
      key = "page:" + pageKey(row);
      label = pageNumber(row) ? STRINGS[language === "es" ? "es" : "en"].page.replace("{n}", pageNumber(row)) : "";
      order = Number.isInteger(row.pageIndex) ? row.pageIndex : Number.MAX_SAFE_INTEGER;
    } else if (groupBy === "date") {
      const valid = /^\d{4}-\d{2}-\d{2}$/.test(String(row.date || ""));
      key = "date:" + (valid ? row.date : "");
      label = valid ? dateFormat.format(new Date(row.date + "T00:00:00Z")) : "";
      order = valid ? -Date.parse(row.date + "T00:00:00Z") : Number.MAX_SAFE_INTEGER;
    } else if (groupBy === "color") {
      key = "color:" + (row.color || "");
      label = row.color ? colorLabel(row.color) : "";
      order = colorRank(row.color);
    } else {
      const found = headingForRow(outline, row);
      key = "heading:" + (found ? String(found.index) : "none");
      label = found ? found.title : STRINGS[language === "es" ? "es" : "en"].unsectioned;
      order = found ? found.index : Number.MAX_SAFE_INTEGER;
    }
    if (!groups.has(key)) groups.set(key, { key, label, order, rows: [] });
    groups.get(key).rows.push(row);
  }
  return [...groups.values()].sort((a, b) => a.order - b.order);
}

/** Whether any facet other than the toolbar's own search/comment/colour hiding is on. */
function filterCount(state) {
  return state.tags.size + state.pages.size + (state.from ? 1 : 0) + (state.to ? 1 : 0);
}

export function mountReadingNotes(win, options = {}) {
  const doc = win.document;
  const Zotero = options.Zotero;
  const root = options.root || doc.getElementById("nd-notes-root");
  const language = options.language === "es" ? "es" : "en";
  const tr = readingNotesStrings(language);
  const reportTr = annotationStrings(language);
  const el = (tag, cls, text) => element(doc, tag, cls, text);
  const icon = (name, size = 15) => (win.NodusIcons ? win.NodusIcons.svg(name, { size }) : "");
  const compare = new Intl.Collator(language, { numeric: true, sensitivity: "base" }).compare;
  const getImage = annotationImageLoader(Zotero);
  // The report and Zotero's own reader live in the main window, not in the sidebar
  // iframe: use it for the modal preview, the file picker and opening a reader.
  const mainWindow = options.mainWindow || win;
  let meaningsCache = null;
  const meanings = () => {
    if (meaningsCache) return meaningsCache;
    try { meaningsCache = options.readMeanings ? options.readMeanings() : {}; } catch { meaningsCache = {}; }
    return meaningsCache;
  };
  const colorLabel = (color) => {
    const custom = meanings()[color];
    return custom || reportTr(COLORS[String(color || "").toLowerCase()] || "noColor");
  };
  const confirm = options.confirm || (async (message) => win.confirm(message));
  let closed = false;
  let loadingPromise = null;
  let statusTimer = null;

  const state = {
    rows: [], outline: null,
    query: "", comment: "", colors: new Set(), tags: new Set(), pages: new Set(), from: "", to: "",
    sort: "page", group: "none", compact: false, hideOriginals: false,
    editing: null, editor: null, tagInput: null, colorEdit: null, pendingEditorFocus: false, pendingTagFocus: false,
    filtersOpen: false, loading: true, failed: false, noDocument: !options.attachmentID,
    busy: false, pendingRefresh: false, preview: null, message: "",
  };

  root.classList.add("nd-notes");
  root.replaceChildren();

  const search = el("input", "nd-notes-search");
  search.type = "search";
  search.placeholder = tr("search");
  search.setAttribute("aria-label", tr("searchAria"));

  const segments = el("div", "nd-notes-seg");
  segments.setAttribute("role", "group");
  segments.setAttribute("aria-label", tr("withComments"));
  const segmentButtons = new Map();
  for (const [mode, label, glyph] of [["", tr("all"), "highlighter"], ["with", tr("withComments"), "message"], ["without", tr("withoutComments"), "message-off"]]) {
    const button = el("button", "nd-notes-seg-btn", "");
    const mark = el("span", "nd-notes-seg-ico");
    mark.setAttribute("aria-hidden", "true");
    mark.innerHTML = icon(glyph, 14);
    button.append(mark, el("span", "nd-notes-seg-label", label));
    button.title = label;
    button.setAttribute("aria-label", label);
    button.type = "button";
    button.dataset.mode = mode;
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => { state.comment = mode; render(); });
    segmentButtons.set(mode, button);
    segments.append(button);
  }

  const colors = el("div", "nd-notes-colors");
  colors.setAttribute("role", "group");
  colors.setAttribute("aria-label", tr("colors"));
  const colorButtons = new Map();
  const allColors = el("button", "nd-notes-color nd-notes-color--all", tr("allColors"));
  allColors.type = "button";
  allColors.setAttribute("aria-pressed", "false");
  allColors.addEventListener("click", () => { state.colors.clear(); render(); });
  colors.append(allColors);
  for (const color of COLOR_KEYS) {
    const button = el("button", "nd-notes-color", "");
    button.type = "button";
    button.dataset.color = color;
    button.title = colorLabel(color);
    button.setAttribute("aria-label", colorLabel(color));
    button.append(swatch(doc, color));
    button.addEventListener("click", () => {
      if (state.colors.has(color)) state.colors.delete(color); else state.colors.add(color);
      render();
    });
    colorButtons.set(color, button);
    colors.append(button);
  }

  const tools = el("div", "nd-notes-tools");
  const count = el("span", "nd-notes-count");
  count.setAttribute("aria-live", "polite");
  const sortSelect = el("select", "nd-notes-select");
  sortSelect.setAttribute("aria-label", tr("sort"));
  const groupSelect = el("select", "nd-notes-select");
  groupSelect.setAttribute("aria-label", tr("group"));
  for (const mode of SORT_MODES) {
    const option = el("option", "", tr("sort" + mode[0].toUpperCase() + mode.slice(1)));
    option.value = mode;
    sortSelect.append(option);
  }
  for (const mode of GROUP_MODES) {
    const option = el("option", "", tr("group" + mode[0].toUpperCase() + mode.slice(1)));
    option.value = mode;
    groupSelect.append(option);
  }
  sortSelect.addEventListener("change", () => { state.sort = sortSelect.value; render(); });
  groupSelect.addEventListener("change", () => { state.group = groupSelect.value; render(); });

  const filterWrap = el("div", "nd-notes-filterwrap");
  const filterButton = el("button", "nd-notes-tool", "");
  filterButton.type = "button";
  filterButton.innerHTML = icon("filter", 14) + '<span class="nd-notes-filtern" hidden></span>';
  filterButton.title = tr("filters");
  filterButton.setAttribute("aria-label", tr("filters"));
  filterButton.setAttribute("aria-expanded", "false");
  const compactButton = el("button", "nd-notes-tool", "");
  compactButton.type = "button";
  compactButton.innerHTML = icon("lines", 15);
  compactButton.setAttribute("aria-pressed", "false");
  compactButton.addEventListener("click", () => { state.compact = !state.compact; render(); });
  const hideButton = el("button", "nd-notes-tool", "");
  hideButton.type = "button";
  hideButton.innerHTML = icon("eye-off", 15);
  hideButton.setAttribute("aria-pressed", "false");
  hideButton.addEventListener("click", () => { state.hideOriginals = !state.hideOriginals; render(); });
  const exportTool = el("button", "nd-notes-tool", "");
  exportTool.type = "button";
  exportTool.innerHTML = icon("download", 15);
  exportTool.title = tr("exportPdf");
  exportTool.setAttribute("aria-label", tr("exportHint"));
  filterWrap.append(filterButton);
  // Keep the native selects as the source of values and disabled options.
  const sortPicker = el("div", "nd-notes-picker"), groupPicker = el("div", "nd-notes-picker");
  tools.append(options.makePicker ? sortPicker : sortSelect, options.makePicker ? groupPicker : groupSelect,
    filterWrap, compactButton, hideButton, exportTool);

  function syncPicker(host, select) {
    if (!options.makePicker) return;
    const items = Array.from(select.options, (option) => ({
      value: option.value, label: option.textContent, disabled: option.disabled,
    }));
    const signature = JSON.stringify([select.value, items.map((item) => item.disabled)]);
    if (host.dataset.pickerState === signature) return;
    host.dataset.pickerState = signature;
    const focused = host.contains(doc.activeElement);
    options.makePicker(host, {
      items, value: select.value, ariaLabel: select.getAttribute("aria-label"), search: false,
      onChange(value) {
        select.value = value;
        select.dispatchEvent(new win.Event("change"));
      },
    });
    if (focused) host.querySelector(".nd-pick-btn")?.focus({ preventScroll: true });
  }

  const filters = el("div", "nd-notes-filters");
  filters.hidden = true;
  const tagsSection = el("section", "nd-notes-filter");
  const tagsTitle = el("div", "nd-notes-filter-title", tr("tags"));
  const tagsList = el("div", "nd-notes-filter-list");
  tagsSection.append(tagsTitle, tagsList);
  const pagesSection = el("section", "nd-notes-filter");
  const pagesTitle = el("div", "nd-notes-filter-title", tr("pages"));
  const pagesList = el("div", "nd-notes-filter-list");
  pagesSection.append(pagesTitle, pagesList);
  const datesSection = el("section", "nd-notes-filter");
  const datesTitle = el("div", "nd-notes-filter-title", tr("dates"));
  const from = el("input", "nd-notes-date");
  from.type = "date"; from.setAttribute("aria-label", tr("from"));
  const to = el("input", "nd-notes-date");
  to.type = "date"; to.setAttribute("aria-label", tr("to"));
  const fromWrap = el("label", "nd-notes-datefield");
  fromWrap.append(el("span", "", tr("from")), from);
  const toWrap = el("label", "nd-notes-datefield");
  toWrap.append(el("span", "", tr("to")), to);
  const dateRow = el("div", "nd-notes-daterow");
  dateRow.append(fromWrap, toWrap);
  datesSection.append(datesTitle, dateRow);
  const clearFilters = el("button", "nd-notes-clear", tr("clear"));
  clearFilters.type = "button";
  filters.append(tagsSection, pagesSection, datesSection, clearFilters);

  const list = el("div", "nd-notes-list");
  list.tabIndex = 0;
  const message = el("p", "nd-notes-message");
  message.setAttribute("role", "status");
  message.hidden = true;

  const foot = el("footer", "nd-notes-foot");
  const sync = el("span", "nd-notes-sync");
  const syncIcon = el("span", "nd-notes-syncico");
  syncIcon.innerHTML = icon("check", 13);
  sync.append(syncIcon, doc.createTextNode(tr("synced")));
  const footExport = el("button", "nd-notes-export", tr("exportPdf"));
  footExport.type = "button";
  footExport.innerHTML = icon("download", 14) + "<span></span>";
  footExport.lastChild.textContent = tr("exportPdf");
  foot.append(sync, count, footExport);

  root.append(search, segments, colors, tools, message, list, foot, filters);

  function setMessage(text) {
    clearTimeout(statusTimer);
    state.message = String(text || "");
    message.textContent = state.message;
    message.hidden = !state.message;
    if (state.message) statusTimer = setTimeout(() => { if (!closed) { message.textContent = ""; message.hidden = true; } }, 6000);
  }

  function drawFilterOptions() {
    const tags = [...new Set(state.rows.flatMap((row) => row.tags || []))].sort(compare);
    tagsList.replaceChildren();
    if (!tags.length) tagsList.append(el("p", "nd-notes-muted", tr("noTags")));
    for (const tag of tags) {
      const label = el("label", "nd-notes-check");
      const check = el("input");
      check.type = "checkbox";
      check.checked = state.tags.has(tag);
      check.addEventListener("change", () => { if (check.checked) state.tags.add(tag); else state.tags.delete(tag); render(); });
      label.append(check, doc.createTextNode(tag));
      tagsList.append(label);
    }
    const pages = [...new Map(state.rows.map((row) => [pageKey(row), pageNumber(row)])).entries()]
      .filter(([key]) => key)
      .sort((a, b) => compare(a[1], b[1]));
    pagesList.replaceChildren();
    if (!pages.length) pagesList.append(el("p", "nd-notes-muted", tr("noPages")));
    for (const [key, label] of pages) {
      const field = el("label", "nd-notes-check");
      const check = el("input");
      check.type = "checkbox";
      check.checked = state.pages.has(key);
      check.addEventListener("change", () => { if (check.checked) state.pages.add(key); else state.pages.delete(key); render(); });
      field.append(check, doc.createTextNode(tr("page", { n: label })));
      pagesList.append(field);
    }
    from.value = state.from;
    to.value = state.to;
  }

  function pruneFilters() {
    const tags = new Set(state.rows.flatMap((row) => row.tags || []));
    for (const tag of state.tags) if (!tags.has(tag)) state.tags.delete(tag);
    const pages = new Set(state.rows.map(pageKey).filter(Boolean));
    for (const page of state.pages) if (!pages.has(page)) state.pages.delete(page);
    const colors = new Set(state.rows.map((row) => row.color).filter(Boolean));
    for (const color of state.colors) if (!colors.has(color)) state.colors.delete(color);
    const headingAvailable = !!(state.outline && state.outline.entries && state.outline.entries.length);
    if (!headingAvailable && state.group === "heading") state.group = "none";
    if (!headingAvailable && state.sort === "heading") state.sort = "page";
  }

  function matchedRows() {
    return filterAnnotations(state.rows, {
      query: state.query, facets: { color: state.colors, tags: state.tags },
      from: state.from, to: state.to, pages: state.pages, comment: state.comment,
    }, meanings());
  }

  function drawChrome(all, matched) {
    const shown = matched.length, total = all.length;
    count.textContent = filterCount(state) || state.comment || state.colors.size || state.query.trim()
      ? tr("countOf", { shown, total }) : tr(total === 1 ? "countOne" : "count", { n: total });
    for (const [mode, button] of segmentButtons) {
      const active = state.comment === mode;
      button.classList.toggle("nd-notes-seg-btn--active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    }
    allColors.classList.toggle("nd-notes-color--active", !state.colors.size);
    allColors.setAttribute("aria-pressed", !state.colors.size ? "true" : "false");
    for (const [color, button] of colorButtons) {
      const active = state.colors.has(color);
      button.classList.toggle("nd-notes-color--active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    }
    sortSelect.value = state.sort;
    groupSelect.value = state.group;
    for (const mode of SORT_MODES) {
      const option = sortSelect.querySelector('option[value="' + mode + '"]');
      if (option) option.disabled = mode === "heading" && !(state.outline && state.outline.entries && state.outline.entries.length);
    }
    for (const mode of GROUP_MODES) {
      const option = groupSelect.querySelector('option[value="' + mode + '"]');
      if (option) option.disabled = mode === "heading" && !(state.outline && state.outline.entries && state.outline.entries.length);
    }
    syncPicker(sortPicker, sortSelect);
    syncPicker(groupPicker, groupSelect);
    compactButton.classList.toggle("nd-notes-tool--on", state.compact);
    compactButton.setAttribute("aria-pressed", state.compact ? "true" : "false");
    compactButton.title = tr(state.compact ? "expanded" : "compact");
    compactButton.setAttribute("aria-label", compactButton.title);
    hideButton.classList.toggle("nd-notes-tool--on", state.hideOriginals);
    hideButton.setAttribute("aria-pressed", state.hideOriginals ? "true" : "false");
    hideButton.title = tr(state.hideOriginals ? "showOriginals" : "hideOriginals");
    hideButton.setAttribute("aria-label", hideButton.title);
    const activeFilters = filterCount(state);
    filterButton.classList.toggle("nd-notes-tool--on", activeFilters > 0);
    filterButton.setAttribute("aria-expanded", state.filtersOpen ? "true" : "false");
    const badge = filterButton.querySelector(".nd-notes-filtern");
    badge.hidden = !activeFilters;
    badge.textContent = activeFilters ? String(activeFilters) : "";
    exportTool.disabled = !matched.length || !!state.preview;
    footExport.disabled = exportTool.disabled;
  }

  // Research Canvas, only when the host passes a way to reach it: the canvas keeps the
  // annotation's id and reads it from Zotero, so nothing is copied or changed here.
  function sendToCanvas(rows) {
    const ids = rows.map((row) => row.annotationID).filter((id) => Number.isInteger(id));
    if (!ids.length || !options.addToCanvas) return;
    Promise.resolve(options.addToCanvas(ids.map((id) => ({ kind: "item", id })))).catch((error) => Zotero.logError(error));
  }

  // Notepad: the picker asks where and how; the annotation keeps its link to the PDF.
  function sendToNotepad(rows) {
    const ids = rows.map((row) => row.annotationID).filter((id) => Number.isInteger(id));
    if (!ids.length || !options.addToNotepad) return;
    Promise.resolve(options.addToNotepad(ids.map((id) => ({ kind: "item", id })))).catch((error) => Zotero.logError(error));
  }

  function emptyState(text) {
    const box = el("div", "nd-notes-empty");
    const mark = el("span", "nd-notes-emptyico");
    mark.innerHTML = icon(state.noDocument ? "book" : "highlighter", 26);
    box.append(mark, el("p", "", text));
    return box;
  }

  function groupHeader(group) {
    const header = el("div", "nd-notes-group");
    header.append(el("span", "nd-notes-group-title", group.label || tr("unsectioned")), el("span", "nd-notes-group-count", String(group.rows.length)));
    return header;
  }

  function card(row) {
    const article = el("article", "nd-note" + (state.compact ? " nd-note--compact" : ""));
    const color = row.color || "#ffd400";
    article.style.setProperty("--note-color", color);
    article.style.setProperty("--note-color-soft", hexToRgba(color, 0.13));
    article.style.setProperty("--note-color-line", hexToRgba(color, 0.55));
    const head = el("header", "nd-note-head");
    const dot = el("button", "nd-note-dot", "");
    dot.type = "button";
    dot.title = tr("changeColor");
    dot.setAttribute("aria-label", tr("changeColor"));
    dot.append(swatch(doc, color));
    dot.addEventListener("click", () => {
      if (state.editing === row.id) return;
      state.colorEdit = state.colorEdit === row.id ? null : row.id;
      state.tagInput = null;
      render();
    });
    const pageText = pageNumber(row);
    const meta = el("div", "nd-note-meta");
    meta.append(el("span", "nd-note-page", pageText ? tr("page", { n: pageText }) : tr("noPage")));
    const typeLabel = tr(row.type === "other" ? "other" : row.type);
    meta.append(el("span", "nd-note-type", typeLabel));
    const actions = el("div", "nd-note-actions");
    const navigate = el("button", "nd-notes-icon nd-note-act", "");
    navigate.type = "button"; navigate.innerHTML = icon("locate", 14);
    navigate.title = tr("navigate"); navigate.setAttribute("aria-label", tr("navigate"));
    navigate.addEventListener("click", async () => {
      try { await openAnnotation(Zotero, mainWindow, row); } catch (error) { Zotero.logError(error); setMessage(tr("openError")); }
    });
    const edit = el("button", "nd-notes-icon nd-note-act", "");
    edit.type = "button"; edit.innerHTML = icon("pencil", 14);
    edit.title = row.comment ? tr("editComment") : tr("addComment");
    edit.setAttribute("aria-label", edit.title);
    edit.addEventListener("click", () => openEditor(row));
    const remove = el("button", "nd-notes-icon nd-note-act nd-note-act--danger", "");
    remove.type = "button"; remove.innerHTML = icon("trash", 14);
    remove.title = tr("delete"); remove.setAttribute("aria-label", tr("delete"));
    remove.addEventListener("click", () => deleteRow(row));
    const toCanvas = options.addToCanvas && row.annotationID ? el("button", "nd-notes-icon nd-note-act", "") : null;
    if (toCanvas) {
      toCanvas.type = "button"; toCanvas.innerHTML = icon("canvas", 14);
      toCanvas.title = tr("toCanvas"); toCanvas.setAttribute("aria-label", tr("toCanvas"));
      toCanvas.addEventListener("click", () => sendToCanvas([row]));
    }
    const toNotepad = options.addToNotepad && row.annotationID ? el("button", "nd-notes-icon nd-note-act", "") : null;
    if (toNotepad) {
      toNotepad.type = "button"; toNotepad.innerHTML = icon("pencil", 14);
      toNotepad.title = tr("toNotepad"); toNotepad.setAttribute("aria-label", tr("toNotepad"));
      toNotepad.addEventListener("click", () => sendToNotepad([row]));
    }
    actions.append(navigate, edit, ...(toCanvas ? [toCanvas] : []), ...(toNotepad ? [toNotepad] : []), remove);
    head.append(dot, meta, actions);
    article.append(head);

    if (!state.hideOriginals) {
      if (row.text) {
        const quote = el("blockquote", "nd-note-quote", row.text);
        article.append(quote);
      } else if (row.type === "image" || row.type === "ink") {
        const box = el("div", "nd-note-image");
        box.append(el("p", "nd-notes-muted", tr("loading")));
        article.append(box);
        getImage(row, true).then((src) => {
          if (closed || !box.isConnected) return;
          if (!src) { box.replaceChildren(el("p", "nd-notes-muted", reportTr("imageUnavailable"))); return; }
          const image = el("img");
          image.src = src;
          image.alt = reportTr("imageAlt");
          image.loading = "lazy";
          box.replaceChildren(image);
        }).catch((error) => Zotero.logError(error));
      }
    }

    const commentBox = el("div", "nd-note-comment");
    const label = el("div", "nd-note-label", tr("commentLabel"));
    commentBox.append(label);
    if (state.editing === row.id) {
      const editor = createRichEditor(doc, {
        value: row.comment, placeholder: tr("addComment"),
        ariaLabel: tr("editComment"),
        labels: { bold: tr("bold"), italic: tr("italic"), subscript: tr("subscript"), superscript: tr("superscript"), removeFormat: tr("removeFormat") },
      });
      state.editor = editor;
      state.pendingEditorFocus = true;
      const actions = el("div", "nd-note-editor-actions");
      const cancel = el("button", "nd-notes-ghost", tr("cancel"));
      cancel.type = "button";
      cancel.addEventListener("click", closeEditor);
      const save = el("button", "nd-notes-primary", tr("save"));
      save.type = "button";
      save.addEventListener("click", () => saveComment(row));
      const remove = el("button", "nd-notes-ghost nd-notes-ghost--danger", tr("delete"));
      remove.type = "button";
      remove.addEventListener("click", () => deleteRow(row));
      actions.append(cancel, remove, save);
      commentBox.append(editor.element, actions);
    } else {
      const body = el("div", "nd-note-copy" + (row.comment ? "" : " nd-note-copy--empty"));
      if (row.comment) renderComment(doc, body, row.comment);
      else body.textContent = tr("noComment");
      body.addEventListener("click", () => openEditor(row));
      commentBox.append(body);
    }
    article.append(commentBox);

    if (state.colorEdit === row.id) {
      const palette = el("div", "nd-note-palette");
      for (const choice of COLOR_KEYS) {
        const button = el("button", "nd-notes-color" + (choice === row.color ? " nd-notes-color--active" : ""), "");
        button.type = "button";
        button.title = colorLabel(choice);
        button.setAttribute("aria-label", colorLabel(choice));
        button.append(swatch(doc, choice));
        button.addEventListener("click", () => { state.colorEdit = null; patchRow(row, { color: choice }); });
        palette.append(button);
      }
      article.append(palette);
    }

    const tags = el("div", "nd-note-tags");
    for (const tag of row.tags || []) {
      const chip = el("span", "nd-note-tag");
      chip.append(doc.createTextNode(tag));
      const remove = el("button", "nd-note-tag-x", "×");
      remove.type = "button";
      remove.title = tr("removeTag", { tag });
      remove.setAttribute("aria-label", remove.title);
      remove.addEventListener("click", () => {
        if (state.editing === row.id) return;
        patchRow(row, { tags: (row.tags || []).filter((value) => value !== tag) });
      });
      chip.append(remove);
      tags.append(chip);
    }
    if (state.tagInput === row.id) {
      const input = el("input", "nd-note-taginput");
      input.type = "text";
      input.placeholder = tr("tagPlaceholder");
      input.setAttribute("aria-label", tr("addTag"));
      let done = false;
      const commit = async (value) => {
        if (done) return;
        done = true;
        state.tagInput = null;
        const tag = String(value || "").trim();
        if (!tag) { render(); return; }
        if (!(row.tags || []).includes(tag)) await patchRow(row, { tags: [...(row.tags || []), tag] });
        else render();
      };
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === ",") { event.preventDefault(); void commit(input.value); }
        else if (event.key === "Escape") { event.preventDefault(); done = true; state.tagInput = null; render(); }
      });
      input.addEventListener("blur", () => { if (!done) { done = true; state.tagInput = null; render(); } });
      tags.append(input);
      state.pendingTagFocus = true;
    } else {
      const add = el("button", "nd-note-tagadd", "");
      add.type = "button";
      add.innerHTML = icon("plus", 11) + "<span></span>";
      add.lastChild.textContent = tr("addTag");
      add.addEventListener("click", () => {
        if (state.editing === row.id) return;
        state.tagInput = row.id; state.colorEdit = null; render();
      });
      tags.append(add);
    }
    article.append(tags);
    return article;
  }

  function openEditor(row) {
    state.editing = row.id;
    state.tagInput = null;
    state.colorEdit = null;
    render();
  }

  async function saveComment(row) {
    if (state.busy) return;
    const value = state.editor ? state.editor.getValue() : "";
    if (value === row.comment) { closeEditor(); return; }
    const ok = await patchRow(row, { comment: value }, { rerender: false });
    if (!ok) return;
    state.editing = null;
    state.editor = null;
    await load();
  }

  function closeEditor() {
    state.editing = null;
    state.editor = null;
    if (state.pendingRefresh) { state.pendingRefresh = false; load(); }
    else render();
  }

  async function deleteRow(row) {
    if (state.busy) return;
    const ok = await confirm(tr("deleteConfirm"), tr("delete"));
    if (!ok) return;
    state.busy = true;
    try {
      const item = Zotero.Items.get(row.annotationID);
      if (!item || item.deleted) throw new Error("missing");
      await item.eraseTx();
      if (state.editing === row.id) { state.editing = null; state.editor = null; }
      await load();
    } catch (error) {
      Zotero.logError(error);
      setMessage(tr("deleteError"));
    } finally {
      state.busy = false;
      if (state.pendingRefresh) { state.pendingRefresh = false; await load(); }
    }
  }

  async function patchRow(row, patch, { rerender = true } = {}) {
    if (state.busy) return false;
    state.busy = true;
    try {
      const item = Zotero.Items.get(row.annotationID);
      if (!item || item.deleted) throw new Error("missing");
      if (patch.comment != null) item.annotationComment = patch.comment;
      if (patch.color) item.annotationColor = patch.color;
      if (patch.tags) item.setTags([...new Set(patch.tags.map((tag) => String(tag).trim()).filter(Boolean))]);
      await item.saveTx();
      row.annotationComment = patch.comment != null ? patch.comment : row.annotationComment;
      row.comment = patch.comment != null ? patch.comment : row.comment;
      row.annotationColor = patch.color || row.annotationColor;
      row.color = patch.color || row.color;
      if (patch.tags) { row.tags = [...new Set(patch.tags)]; drawFilterOptions(); }
      state.message = "";
      if (rerender) render();
      return true;
    } catch (error) {
      Zotero.logError(error);
      setMessage(tr("saveError"));
      if (rerender) render();
      return false;
    } finally {
      state.busy = false;
      if (state.pendingRefresh) { state.pendingRefresh = false; await load(); }
    }
  }

  async function exportPdf() {
    const rows = sortNotes(matchedRows(), "page", { language, outline: state.outline });
    if (!rows.length || state.preview) return;
    state.preview = true;
    drawChrome(state.rows, matchedRows());
    setMessage(tr("preparing"));
    try {
      const reportStyle = options.reportStyle
        || await Zotero.File.getContentsFromURLAsync("chrome://nodus/content/annotation-report.css");
      if (closed) return;
      const handle = previewAnnotationReport(mainWindow, {
        Zotero, tr: reportTr, language, entries: rows, meanings: meanings(), reportStyle,
        scope: options.title || "", getImage,
      });
      state.preview = handle;
      await handle.done;
      if (!closed) setMessage(tr("saved"));
    } catch (error) {
      if (!closed) { Zotero.logError(error); setMessage(reportTr("previewError")); }
    } finally {
      state.preview = null;
      if (!closed) drawChrome(state.rows, matchedRows());
    }
  }

  function render() {
    if (closed) return;
    const matched = matchedRows();
    const ordered = sortNotes(matched, state.sort, { language, outline: state.outline });
    const groups = groupNotes(ordered, state.group, { language, outline: state.outline, colorLabel });
    drawChrome(state.rows, matched);
    const scroll = list.scrollTop;
    list.replaceChildren();
    if (state.loading) list.append(emptyState(tr("loading")));
    else if (state.failed) list.append(emptyState(tr("loadError")));
    else if (state.noDocument) list.append(emptyState(tr("noDocument")));
    else if (!state.rows.length) list.append(emptyState(tr("empty")));
    else if (!matched.length) list.append(emptyState(tr("noResults")));
    else {
      for (const group of groups) {
        if (groups.length > 1 && group.label) list.append(groupHeader(group));
        for (const row of group.rows) list.append(card(row));
      }
    }
    list.scrollTop = scroll;
    if (state.pendingEditorFocus && state.editor) {
      state.pendingEditorFocus = false;
      requestAnimationFrame(() => { if (!closed) state.editor?.focus(); });
    }
    if (state.pendingTagFocus) {
      state.pendingTagFocus = false;
      requestAnimationFrame(() => { if (!closed) list.querySelector(".nd-note-taginput")?.focus(); });
    }
  }

  async function load() {
    if (closed) return;
    if (state.busy || state.editing) { state.pendingRefresh = true; return; }
    if (loadingPromise) return loadingPromise;
    state.pendingRefresh = false;
    if (state.noDocument) { state.loading = false; render(); return; }
    meaningsCache = null;
    if (!state.rows.length) state.loading = true;
    render();
    loadingPromise = (async () => {
      try {
        const attachment = Zotero.Items.get(options.attachmentID);
        if (!attachment || attachment.deleted) throw new Error("missing attachment");
        const outlinePromise = options.loadOutline ? Promise.resolve().then(options.loadOutline).catch(() => null) : Promise.resolve(null);
        const [collected, outline] = await Promise.all([Promise.resolve(collectDocumentAnnotations(Zotero, attachment)), outlinePromise]);
        if (closed) return;
        state.rows = collected.rows;
        if (outline) state.outline = outline;
        state.loading = false;
        state.failed = false;
        pruneFilters();
        drawFilterOptions();
        render();
      } catch (error) {
        if (closed) return;
        Zotero.logError(error);
        state.loading = false;
        state.failed = true;
        render();
      }
    })().finally(() => { loadingPromise = null; });
    return loadingPromise;
  }

  function refresh() {
    if (closed) return Promise.resolve();
    if (state.busy || state.editing) { state.pendingRefresh = true; return Promise.resolve(); }
    return load();
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(statusTimer);
    closeFilters();
    doc.removeEventListener("click", onDocumentClick, true);
    doc.removeEventListener("keydown", onDocumentKey, true);
    win.removeEventListener("resize", onResize);
    segmentsObserver?.disconnect();
    gutterHost.style.removeProperty("--nd-notes-gutter");
    try { state.preview?.close(); } catch { /* already closed */ }
    root.replaceChildren();
    root.classList.remove("nd-notes");
  }

  function closeFilters() {
    state.filtersOpen = false;
    filters.hidden = true;
    filterButton.setAttribute("aria-expanded", "false");
  }

  const onDocumentClick = (event) => {
    if (!state.filtersOpen) return;
    if (event.target.closest && event.target.closest(".nd-notes-filterwrap, .nd-notes-filters")) return;
    closeFilters();
  };
  const onDocumentKey = (event) => {
    if (event.key !== "Escape" || !state.filtersOpen) return;
    event.preventDefault();
    closeFilters();
    try { filterButton.focus(); } catch { /* detached */ }
  };
  doc.addEventListener("click", onDocumentClick, true);
  doc.addEventListener("keydown", onDocumentKey, true);
  const onResize = () => { if (state.filtersOpen) closeFilters(); };
  win.addEventListener("resize", onResize);

  // The three comment filters keep their words while they fit; when the panel is too
  // narrow for any of them, all three become icons rather than words cut mid-way.
  let segmentsWidth = -1;
  function fitSegments() {
    if (closed) return;
    const width = segments.clientWidth;
    if (!width || width === segmentsWidth) return;
    segmentsWidth = width;
    segments.classList.remove("nd-notes-seg--icons");
    const cut = [...segmentButtons.values()].some((button) => {
      const label = button.querySelector(".nd-notes-seg-label");
      return !!label && label.scrollWidth > label.clientWidth + 1;
    });
    segments.classList.toggle("nd-notes-seg--icons", cut);
  }
  // A classic (always visible) scrollbar narrows the cards by its width. The panel keeps
  // that width as a right gutter for every row above and below the list, so the toolbar,
  // filters and document card end exactly where the cards end.
  const gutterHost = root.parentElement && root.parentElement.classList.contains("nd-notes-panel") ? root.parentElement : root;
  let gutter = -1;
  function syncGutter() {
    if (closed || !list.offsetWidth) return;
    const next = Math.max(0, list.offsetWidth - list.clientWidth);
    if (next === gutter) return;
    gutter = next;
    gutterHost.style.setProperty("--nd-notes-gutter", next + "px");
  }
  const segmentsObserver = typeof win.ResizeObserver === "function"
    ? new win.ResizeObserver(() => { syncGutter(); fitSegments(); }) : null;
  segmentsObserver?.observe(segments);
  segmentsObserver?.observe(list);

  search.addEventListener("input", () => { state.query = search.value; render(); });
  from.addEventListener("change", () => { state.from = from.value; render(); });
  to.addEventListener("change", () => { state.to = to.value; render(); });
  clearFilters.addEventListener("click", () => {
    state.tags.clear(); state.pages.clear(); from.value = to.value = ""; state.from = state.to = "";
    drawFilterOptions(); render();
  });
  filterButton.addEventListener("click", () => {
    state.filtersOpen = !state.filtersOpen;
    filters.hidden = !state.filtersOpen;
    filterButton.setAttribute("aria-expanded", state.filtersOpen ? "true" : "false");
    if (!state.filtersOpen) return;
    drawFilterOptions();
    // The button can sit at the left or the right of a wrapped toolbar: anchor the
    // panel to it but clamp it inside the sidebar so it is never clipped.
    const rootRect = root.getBoundingClientRect();
    const buttonRect = filterButton.getBoundingClientRect();
    const width = Math.min(304, Math.max(180, rootRect.width - 28));
    let left = buttonRect.right - rootRect.left - width;
    left = Math.max(14, Math.min(left, rootRect.width - 14 - width));
    const top = buttonRect.bottom - rootRect.top + 5;
    filters.style.width = width + "px";
    filters.style.left = left + "px";
    filters.style.top = top + "px";
    filters.style.maxHeight = Math.max(200, rootRect.height - top - 14) + "px";
  });
  filters.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    closeFilters();
    try { filterButton.focus(); } catch { /* detached */ }
  });
  exportTool.addEventListener("click", () => { void exportPdf(); });
  footExport.addEventListener("click", () => { void exportPdf(); });

  load();

  return {
    refresh,
    close,
    language,
    get rows() { return state.rows; },
    get outline() { return state.outline; },
    get closed() { return closed; },
  };
}
