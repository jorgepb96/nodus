import {
  COLORS, FACETS, annotationSort, collectAnnotations, colorName, facetOptions, filterAnnotations, isImage, searchText,
} from "./annotation-data.sys.mjs";
import { previewAnnotationReport } from "./annotation-report.sys.mjs";

const PAGE_SIZE = 50;
const HTML = "http://www.w3.org/1999/xhtml";
export const MARKER = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#cc2936" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 9-9m-4 5 5 5m-4 4 8-8M6 15l-3 3v3h6l3-3"/></svg>';

export function element(doc, tag, className = "", text) {
  const node = doc.createElementNS(HTML, tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function annotationImageLoader(Zotero) {
  const pending = new Map();
  return async (row, renderMissing = false) => {
    const item = Zotero.Items.get(row.annotationID);
    if (!item || item.deleted) return "";
    const read = async () => {
      if (!await Zotero.Annotations.hasCacheImage(item)) return "";
      return Zotero.File.generateDataURI(Zotero.Annotations.getCacheImagePath(item), "image/png");
    };
    try {
      const existing = await read();
      if (existing || !renderMissing) return existing;
      if (!pending.has(row.attachmentID)) {
        const job = Zotero.PDFWorker.renderAttachmentAnnotations(row.attachmentID)
          .catch(error => Zotero.logError(error)).finally(() => pending.delete(row.attachmentID));
        pending.set(row.attachmentID, job);
      }
      await pending.get(row.attachmentID);
      return await read();
    } catch (error) {
      Zotero.logError(error);
      return "";
    }
  };
}

export function mountAnnotationCenter(win, { Zotero, scopes, initial, language, tr, style, reportStyle, readMeanings, writeMeanings }) {
  const doc = win.document;
  const make = (tag, cls, text) => element(doc, tag, cls, text);
  const localDate = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" });
  const localeCompare = new Intl.Collator(language, { numeric: true, sensitivity: "base" }).compare;
  const comparators = annotationSort(language);
  const getImage = annotationImageLoader(Zotero);
  const oldFocus = doc.activeElement;
  const modal = make("dialog", "nd-ann");
  modal.lang = language;
  modal.setAttribute("aria-label", tr("title"));
  const css = make("style", "", style);
  const facets = Object.fromEntries(FACETS.map(key => [key, new Set()]));
  const selected = new Set();
  let rows = [], matches = [], options = {}, meanings = readMeanings(), page = 0;
  let loading, tornDown, loadFailed, previewing = false;
  let observer, searchTimer, previewHandle;
  const button = (key, action, cls, label = tr(key)) => {
    const b = make("button", cls, label);
    b.type = "button";
    b.addEventListener("click", action);
    if (label !== tr(key)) {
      b.title = tr(key);
      b.setAttribute("aria-label", b.title);
    }
    return b;
  };
  const dropdown = entries => {
    const select = make("select");
    for (const [value, name] of entries) {
      const option = make("option", "", name);
      option.value = value;
      select.append(option);
    }
    return select;
  };
  const labeled = (key, control) => {
    const label = make("label", "nd-ann-field");
    label.append(make("span", "", tr(key)), control);
    return label;
  };
  const status = make("p", "nd-ann-status");
  status.setAttribute("role", "status");
  const heading = make("header", "nd-ann-head");
  const title = make("h1");
  const mark = make("span", "nd-ann-mark");
  mark.setAttribute("aria-hidden", "true");
  mark.innerHTML = MARKER;
  title.append(mark, doc.createTextNode(tr("title")));
  heading.append(title, button("close", close, "nd-ann-icon", "×"));

  const selection = dropdown(scopes.map((scope, index) => [String(index), scope.label]));
  selection.value = String(initial);
  const recursive = make("input");
  recursive.type = "checkbox";
  recursive.checked = true;
  const recursion = make("label", "nd-ann-check");
  recursion.append(recursive, doc.createTextNode(tr("subcollections")));
  const scopeRow = make("div", "nd-ann-scope");
  scopeRow.append(labeled("scope", selection), recursion, button("refresh", () => load()),
    button("meanings", editMeanings, "nd-ann-meaning-action"));
  const search = make("input", "nd-ann-search");
  search.type = "search";
  search.placeholder = tr("query");
  search.setAttribute("aria-label", tr("query"));
  search.addEventListener("input", () => {
    win.clearTimeout(searchTimer);
    searchTimer = win.setTimeout(() => updateMatches(), 130);
  });

  const filters = make("div", "nd-ann-filterbar");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", tr("filters"));
  const menus = {};
  for (const key of FACETS) {
    const details = make("details", "nd-ann-facet");
    const summary = make("summary", "", tr(key));
    const find = make("input");
    find.type = "search";
    find.placeholder = tr("findOption");
    find.setAttribute("aria-label", tr(key) + " · " + tr("findOption"));
    const list = make("div", "nd-ann-options");
    const popup = make("div", "nd-ann-popup");
    popup.append(find, list);
    details.append(summary, popup);
    details.addEventListener("toggle", () => {
      if (details.open) {
        for (const menu of Object.values(menus)) if (menu.details !== details) menu.details.open = false;
        drawFacet(key);
        if (find.hidden) list.querySelector("input")?.focus();
        else find.focus();
      }
    });
    find.addEventListener("input", () => drawFacet(key));
    menus[key] = { details, summary, find, list };
    filters.append(details);
  }
  modal.addEventListener("click", event => {
    if (!event.target.closest(".nd-ann-facet")) {
      for (const { details } of Object.values(menus)) details.open = false;
    }
  });

  const from = make("input"), to = make("input");
  from.type = to.type = "date";
  for (const entry of [from, to]) entry.addEventListener("change", () => updateMatches());
  const clear = button("clear", () => {
    resetFilters();
    updateMatches();
  });
  filters.append(labeled("from", from), labeled("to", to), clear);

  const tools = make("div", "nd-ann-results-bar");
  const counts = make("span", "nd-ann-count");
  counts.setAttribute("aria-live", "polite");
  const sort = dropdown(Object.keys(comparators).map(key => [key, tr(key)]));
  sort.addEventListener("change", () => updateMatches());
  const selectResults = button("selectResults", () => {
    for (const row of matches) selected.add(row.id);
    syncSelection();
  });
  const clearSelection = button("clearSelection", () => {
    selected.clear();
    syncSelection();
  });
  tools.append(counts, labeled("sort", sort), selectResults, clearSelection);

  const results = make("div", "nd-ann-results");
  results.tabIndex = 0;
  const navigation = make("nav", "nd-ann-navigation");
  const pageNumber = make("span");
  const prev = button("previous", () => { page--; drawResults(); });
  const next = button("next", () => { page++; drawResults(); });
  navigation.append(prev, pageNumber, next);

  const exportMode = dropdown(["exportFiltered", "exportAll", "exportSelected"].map(key => [key, tr(key)]));
  const preview = button("preview", startPreview, "nd-ann-primary");
  exportMode.addEventListener("change", syncSelection);
  const footer = make("footer", "nd-ann-footer");
  footer.append(navigation, labeled("exportScope", exportMode), preview);
  modal.append(heading, scopeRow, search, filters, tools, results, status, footer);

  function syncSelection() {
    counts.textContent = tr("counts", { shown: matches.length, total: rows.length, selected: selected.size });
    for (const checkbox of results.querySelectorAll("input[data-annotation]")) {
      checkbox.checked = selected.has(checkbox.dataset.annotation);
    }
    selectResults.disabled = !matches.some(row => !selected.has(row.id));
    clearSelection.disabled = !selected.size;
    const exportCount = exportMode.value === "exportAll" ? rows.length
      : exportMode.value === "exportSelected" ? selected.size : matches.length;
    preview.disabled = !!loading || previewing || !exportCount;
  }

  function exportRows() {
    if (exportMode.value === "exportAll") return rows;
    if (exportMode.value === "exportSelected") return rows.filter(row => selected.has(row.id));
    return matches;
  }

  function facetLabel(key, value, label) {
    if (key === "color") return meanings[value] || colorName(value, tr);
    if (key === "type") return tr(value);
    return label || tr("untitled");
  }

  function drawFacet(key) {
    const { list, find, summary } = menus[key];
    summary.textContent = tr(key) + (facets[key].size ? ` (${facets[key].size})` : "");
    const values = options[key] ?? new Map();
    find.hidden = values.size <= 10;
    const query = searchText(find.value);
    const entries = [...values].map(([value, raw]) => [value, facetLabel(key, value, raw)])
      .sort((a, b) => localeCompare(a[1], b[1]));
    list.replaceChildren();
    for (const [value, label] of entries) {
      if (query && !searchText(label).includes(query)) continue;
      const check = make("input");
      check.type = "checkbox";
      check.checked = facets[key].has(value);
      check.addEventListener("change", () => {
        if (check.checked) facets[key].add(value);
        else facets[key].delete(value);
        summary.textContent = tr(key) + (facets[key].size ? ` (${facets[key].size})` : "");
        updateMatches();
      });
      const field = make("label", "nd-ann-check");
      field.append(check);
      if (key === "color" && value) field.append(swatch(value));
      field.append(doc.createTextNode(label));
      list.append(field);
    }
    if (!list.childElementCount) list.append(make("p", "nd-ann-muted", tr("noResults")));
  }

  function swatch(color) {
    const dot = make("span", "nd-ann-swatch");
    dot.style.backgroundColor = color;
    dot.setAttribute("aria-hidden", "true");
    return dot;
  }

  function resetFilters() {
    search.value = from.value = to.value = "";
    for (const key of FACETS) {
      facets[key].clear();
      menus[key].find.value = "";
      drawFacet(key);
    }
  }

  function drawResults() {
    observer?.disconnect();
    results.replaceChildren();
    results.scrollTop = 0;
    const pages = Math.ceil(matches.length / PAGE_SIZE);
    pageNumber.textContent = tr("resultPage", { page: page + 1, total: pages });
    navigation.hidden = pages < 2;
    prev.disabled = page === 0;
    next.disabled = page + 1 >= pages;
    if (loading || loadFailed || !matches.length) {
      results.append(make("p", "nd-ann-empty", tr(loading ? "loading" : loadFailed ? "loadError" : rows.length ? "noResults" : "empty")));
    } else {
      const lazyImages = new Map();
      observer = new win.IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          lazyImages.get(entry.target)?.();
          lazyImages.delete(entry.target);
        }
      }, { root: results, rootMargin: "160px" });
      const fragment = doc.createDocumentFragment();
      for (const row of matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)) {
        fragment.append(card(row, lazyImages));
      }
      results.append(fragment);
    }
    syncSelection();
  }

  function card(row, lazyImages) {
    const item = make("article", "nd-ann-card");
    if (row.color) item.style.setProperty("--nd-annotation-color", row.color);
    const check = make("input");
    check.type = "checkbox";
    check.dataset.annotation = row.id;
    check.setAttribute("aria-label", tr("select") + " · " + (row.reference.title || tr("untitled"))
      + (row.page ? " · " + tr("page", { n: row.page }) : ""));
    check.addEventListener("change", () => {
      if (check.checked) selected.add(row.id);
      else selected.delete(row.id);
      syncSelection();
    });
    const main = make("div", "nd-ann-card-body");
    const annotationMeta = make("p", "nd-ann-card-meta");
    annotationMeta.append(make("strong", "", tr(row.type)));
    if (row.color) annotationMeta.append(swatch(row.color), make("span", "", meanings[row.color] || colorName(row.color, tr)));
    if (row.date) annotationMeta.append(make("span", "", localDate.format(new Date(row.date))));
    if (row.author) annotationMeta.append(make("span", "", row.author));
    main.append(annotationMeta);
    if (row.text) {
      main.append(make("div", "nd-ann-copy-label", tr("original")), make("blockquote", "nd-ann-copy", row.text));
    }
    if (isImage(row)) {
      const container = make("div", "nd-ann-image");
      container.setAttribute("aria-label", tr("imageAlt"));
      lazyImages.set(container, async () => {
        const src = await getImage(row, true);
        if (!container.isConnected) return;
        if (src) {
          const image = make("img");
          image.alt = tr("imageAlt");
          image.src = src;
          container.replaceChildren(image);
        } else {
          container.replaceChildren(make("p", "nd-ann-muted", tr("imageUnavailable")));
        }
      });
      observer.observe(container);
      main.append(container);
    }
    if (row.comment) {
      const comment = make("div", "nd-ann-comment");
      comment.append(make("div", "nd-ann-copy-label", tr("comment")), make("p", "nd-ann-copy", row.comment));
      main.append(comment);
    }
    const citation = make("p", "nd-ann-citation");
    citation.append(make("strong", "", row.reference.title || tr("untitled")));
    const details = [row.reference.authors.join(", "), row.reference.year,
      row.attachmentTitle !== row.reference.title ? row.attachmentTitle : "",
      row.page ? tr("page", { n: row.page }) : ""].filter(Boolean).join(" · ");
    if (details) citation.append(doc.createTextNode(" · " + details));
    main.append(citation);
    if (row.tags.length) {
      const tags = make("ul", "nd-ann-tags");
      tags.setAttribute("aria-label", tr("tags"));
      for (const tag of row.tags) tags.append(make("li", "", tag));
      main.append(tags);
    }
    item.append(check, main, button("open", async () => {
      try {
        const attachment = Zotero.Items.get(row.attachmentID);
        if (!attachment || attachment.deleted) throw new Error("Missing attachment");
        const location = { annotationID: row.annotationKey };
        if (await attachment.fileExists()) await Zotero.Reader.open(attachment.id, location);
        else await win.ZoteroPane.viewAttachment(attachment.id, null, false, { location });
        close();
      } catch (error) {
        Zotero.logError(error);
        status.textContent = tr("openError");
      }
    }, "nd-ann-icon", "↗"));
    return item;
  }

  function updateMatches() {
    win.clearTimeout(searchTimer);
    matches = filterAnnotations(rows, { query: search.value, from: from.value, to: to.value, facets }, meanings)
      .sort(comparators[sort.value]);
    page = 0;
    drawResults();
  }

  async function load(reset = false) {
    loading?.abort();
    const request = new win.AbortController();
    loading = request;
    loadFailed = false;
    status.textContent = "";
    const scope = scopes[Number(selection.value)];
    recursion.hidden = scope.kind !== "collection";
    if (reset) {
      rows = [];
      options = {};
      selected.clear();
      resetFilters();
    }
    drawResults();
    try {
      const loaded = await collectAnnotations(Zotero, { ...scope, recursive: recursive.checked }, {
        signal: request.signal, yieldToUI: () => new Promise(resolve => win.setTimeout(resolve, 0)),
      });
      if (request.signal.aborted) return;
      rows = loaded;
      const present = new Set(rows.map(row => row.id));
      for (const id of selected) if (!present.has(id)) selected.delete(id);
      options = facetOptions(rows);
      for (const key of FACETS) {
        for (const value of facets[key]) if (!options[key].has(value)) facets[key].delete(value);
        drawFacet(key);
      }
    } catch (error) {
      if (request.signal.aborted) return;
      Zotero.logError(error);
      loadFailed = true;
      options = {};
      rows = [];
      selected.clear();
    } finally {
      if (loading === request && !request.signal.aborted) {
        loading = null;
        updateMatches();
      }
    }
  }

  function editMeanings() {
    const editor = make("dialog", "nd-ann nd-ann-meanings");
    editor.lang = language;
    editor.setAttribute("aria-label", tr("meanings"));
    const fields = make("div", "nd-ann-colors");
    const inputs = new Map();
    for (const color of new Set([...Object.keys(COLORS), ...Object.keys(meanings), ...(options.color?.keys() || [])])) {
      if (!color) continue;
      const field = make("label", "nd-ann-field");
      const name = make("span");
      name.append(swatch(color), doc.createTextNode(colorName(color, tr)));
      const input = make("input");
      input.type = "text";
      input.value = meanings[color] || "";
      inputs.set(color, input);
      field.append(name, input);
      fields.append(field);
    }
    const error = make("p", "nd-ann-status");
    error.setAttribute("role", "alert");
    const actions = make("footer", "nd-ann-footer");
    actions.append(button("close", () => editor.close()), button("save", () => {
      const next = Object.fromEntries([...inputs].map(([color, input]) => [color, input.value.trim()]).filter(([, label]) => label));
      try {
        writeMeanings(next);
        meanings = next;
        drawFacet("color");
        updateMatches();
        editor.close();
      } catch (failure) {
        Zotero.logError(failure);
        error.textContent = tr("meaningError");
      }
    }, "nd-ann-primary"));
    editor.append(make("h2", "", tr("meanings")), make("p", "nd-ann-muted", tr("meaningHint")), fields, error, actions);
    editor.addEventListener("close", () => editor.remove(), { once: true });
    modal.append(editor);
    editor.showModal();
  }

  async function startPreview() {
    win.clearTimeout(searchTimer);
    if (exportMode.value === "exportFiltered") updateMatches();
    const entries = exportRows();
    if (loading || loadFailed || previewing || !entries.length) return;
    previewing = true;
    syncSelection();
    status.textContent = tr("preparing");
    try {
      previewHandle = previewAnnotationReport(win, { Zotero, tr, language, entries, meanings, reportStyle,
        scope: scopes[Number(selection.value)].name, getImage });
      const saved = await previewHandle.done;
      status.textContent = saved ? tr("saved") : "";
    } catch (error) {
      Zotero.logError(error);
      status.textContent = tr("previewError");
    } finally {
      previewing = false;
      previewHandle = null;
      syncSelection();
    }
  }

  function close() {
    if (tornDown) return;
    tornDown = true;
    loading?.abort();
    observer?.disconnect();
    previewHandle?.close();
    win.clearTimeout(searchTimer);
    for (const child of modal.querySelectorAll("dialog[open]")) child.close();
    if (modal.open) modal.close();
    modal.remove();
    css.remove();
    oldFocus?.focus();
  }

  selection.addEventListener("change", () => load(true));
  recursive.addEventListener("change", () => load());
  modal.addEventListener("close", close, { once: true });
  doc.documentElement.append(css, modal);
  modal.showModal();
  search.focus();
  load();
  return { close, get closed() { return tornDown; } };
}
