export const COLORS = {
  "#ffd400": "yellow", "#ff6666": "red", "#5fb236": "green", "#2ea8e5": "blue",
  "#a28ae5": "purple", "#e56eee": "magenta", "#f19837": "orange", "#aaaaaa": "gray",
};
export const TYPES = ["highlight", "underline", "note", "text", "image", "ink"];
export const FACETS = ["color", "tags", "authors", "document", "type"];
export const itemKey = item => `${item.libraryID}:${item.key}`;
export const colorValue = value => /^#[0-9a-f]{6}$/i.test(value || "") ? value.toLowerCase() : "";
export const isImage = row => row.type === "image" || row.type === "ink";
export const searchText = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const colorName = (color, tr) => COLORS[color] ? tr(COLORS[color]) : color || tr("noColor");

const METADATA = {
  date: "date", publication: "publicationTitle", publisher: "publisher", place: "place",
  volume: "volume", issue: "issue", pages: "pages", edition: "edition", series: "series",
  language: "language", doi: "DOI", isbn: "ISBN", issn: "ISSN", url: "url",
};

const usable = item => !!item && !item.deleted && !item.isFeedItem;

export function referenceFor(item) {
  if (!usable(item)) return null;
  if (item.isAnnotation()) item = item.parentItem;
  if (!usable(item)) return null;
  if (item?.isAttachment() && item.parentItemID) item = item.parentItem;
  if (!usable(item)) return null;
  return item.isRegularItem() || item.isFileAttachment() ? item : null;
}

function bibliography(Zotero, item) {
  const creators = item.getCreators();
  const primary = Zotero.CreatorTypes.getPrimaryIDForType(item.itemTypeID);
  const names = entries => entries.map(({ firstName, lastName }) => [firstName, lastName].filter(Boolean).join(" ")).filter(Boolean);
  const authors = names(creators.filter(creator => creator.creatorTypeID === primary));
  const contributors = names(creators.filter(creator => creator.creatorTypeID !== primary));
  const metadata = Object.fromEntries(Object.entries(METADATA).map(([label, field]) =>
    [label, item.getField(field, false, true)]).filter(([, value]) => value));
  return { id: itemKey(item), title: item.getDisplayTitle(), authors, contributors, metadata,
    year: item.getField("year"), tags: item.getTags().map(({ tag }) => tag) };
}

function positionOf(annotation) {
  try {
    return JSON.parse(annotation.annotationPosition) || {};
  } catch {
    return {};
  }
}

export async function collectAnnotations(Zotero, scope, { signal, yieldToUI } = {}) {
  const references = [];
  if (scope.kind === "selection") {
    const ids = await Zotero.Items.getAsync(scope.ids);
    references.push(...ids);
  } else if (scope.kind === "collection") {
    const pending = scope.ids.map(id => Zotero.Collections.get(id));
    const seen = new Set();
    while (pending.length) {
      const collection = pending.pop();
      if (!collection || collection.deleted || seen.has(collection.id)) continue;
      seen.add(collection.id);
      for (const item of collection.getChildItems()) references.push(item);
      if (scope.recursive) for (const child of collection.getChildCollections()) pending.push(child);
    }
  } else {
    for (const libraryID of scope.ids) {
      for (const item of await Zotero.Items.getAll(libraryID, true)) references.push(item);
    }
  }

  const rows = new Map();
  const seen = new Set();
  let processed = 0;
  for (const item of references) {
    signal?.throwIfAborted();
    if (yieldToUI && ++processed % 250 === 0) await yieldToUI();
    const reference = referenceFor(item);
    if (!reference || seen.has(reference.id)) continue;
    seen.add(reference.id);
    const attachments = reference.isAttachment() ? [reference]
      : Zotero.Items.get(reference.getAttachments());
    let work;
    for (const attachment of attachments) {
      if (!usable(attachment) || !attachment.attachmentReaderType || !attachment.isFileAttachment()) continue;
      for (const annotation of attachment.getAnnotations()) {
        const id = itemKey(annotation);
        if (!usable(annotation) || rows.has(id)) continue;
        work ??= bibliography(Zotero, reference);
        const { pageIndex } = positionOf(annotation);
        const created = annotation.dateAdded || "";
        const date = created.slice(0, 10);
        const author = annotation.annotationAuthorName ||
          (annotation.createdByUserID && Zotero.Users.getName(annotation.createdByUserID)) || "";
        const type = annotation.annotationType;
        const text = type === "highlight" || type === "underline" ? annotation.annotationText || "" : "";
        const comment = annotation.annotationComment || "";
        const page = annotation.annotationPageLabel || (Number.isInteger(pageIndex) ? String(pageIndex + 1) : "");
        const attachmentTitle = attachment.id !== reference.id ? attachment.getDisplayTitle() : "";
        const tags = [...new Set([...annotation.getTags().map(({ tag }) => tag), ...work.tags])];
        const authors = [...new Set([...work.authors, ...work.contributors, author].filter(Boolean))];
        rows.set(id, {
          id, reference: work, attachmentID: attachment.id, attachmentTitle, attachmentKey: itemKey(attachment),
          annotationID: annotation.id, annotationKey: annotation.key, page, pageIndex,
          sortIndex: annotation.annotationSortIndex || "", created, date, author, type: TYPES.includes(type) ? type : "other",
          color: colorValue(annotation.annotationColor), text, comment, tags, authors, document: work.id,
          search: searchText([text, comment, work.title, attachmentTitle, page, ...authors, ...tags,
            ...Object.values(work.metadata)].join("\n")),
        });
      }
    }
  }
  return [...rows.values()];
}

const valuesFor = (row, key) => Array.isArray(row[key]) ? row[key] : [row[key]];

export function facetOptions(rows) {
  const options = Object.fromEntries(FACETS.map(key => [key, new Map()]));
  for (const row of rows) {
    for (const key of FACETS) {
      for (const value of valuesFor(row, key)) {
        const label = key === "document" ? row.reference.title : value;
        options[key].set(value, label);
      }
    }
  }
  return options;
}

export function filterAnnotations(rows, { query = "", facets = {}, from = "", to = "" }, meanings = {}) {
  const terms = searchText(query).trim().split(/\s+/).filter(Boolean);
  return rows.filter(row => {
    if ((from || to) && (!row.date || (from && row.date < from) || (to && row.date > to))) return false;
    if (FACETS.some(key => facets[key]?.size && !valuesFor(row, key).some(value => facets[key].has(value)))) return false;
    if (!terms.length) return true;
    const search = row.search + " " + searchText(meanings[row.color] || "");
    return terms.every(term => search.includes(term));
  });
}

export function annotationSort(language) {
  const compare = new Intl.Collator(language, { numeric: true, sensitivity: "base" }).compare;
  const byReference = (a, b) => compare(a.reference.title, b.reference.title)
    || compare(a.reference.id, b.reference.id);
  const byPage = (a, b) => {
    if (a.attachmentKey === b.attachmentKey && Number.isInteger(a.pageIndex) && Number.isInteger(b.pageIndex)) {
      return a.pageIndex - b.pageIndex || compare(a.sortIndex, b.sortIndex) || compare(a.id, b.id);
    }
    return Number(!a.page) - Number(!b.page) || compare(a.page, b.page);
  };
  return {
    referenceSort: (a, b) => byReference(a, b) || compare(a.attachmentTitle, b.attachmentTitle)
      || compare(a.attachmentKey, b.attachmentKey) || byPage(a, b) || compare(a.id, b.id),
    pageSort: (a, b) => Number(!a.page) - Number(!b.page) || compare(a.page, b.page)
      || byReference(a, b) || compare(a.attachmentKey, b.attachmentKey) || byPage(a, b) || compare(a.id, b.id),
    newest: (a, b) => compare(b.created, a.created) || byReference(a, b) || compare(a.id, b.id),
    oldest: (a, b) => Number(!a.created) - Number(!b.created) || compare(a.created, b.created)
      || byReference(a, b) || compare(a.id, b.id),
  };
}
