import { commentPlainText } from "./annotation-shared.sys.mjs";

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

/** One annotation item as the row every annotation view uses. The Annotation Center
 *  (many references) and Reading Notes (the open document) share it, so both filter the
 *  same shape and the PDF report receives the same fields. */
export function annotationRow(Zotero, annotation, { work, attachment, attachmentTitle = "", includeWorkTags = true }) {
  const id = itemKey(annotation);
  const { pageIndex } = positionOf(annotation);
  const created = annotation.dateAdded || "";
  const date = created.slice(0, 10);
  const author = annotation.annotationAuthorName
    || (annotation.createdByUserID && Zotero.Users.getName(annotation.createdByUserID)) || "";
  const type = annotation.annotationType;
  const text = type === "highlight" || type === "underline" ? annotation.annotationText || "" : "";
  const comment = annotation.annotationComment || "";
  const plainComment = commentPlainText(comment);
  const page = annotation.annotationPageLabel || (Number.isInteger(pageIndex) ? String(pageIndex + 1) : "");
  const ownTags = [...new Set(annotation.getTags().map(({ tag }) => tag))];
  const tags = includeWorkTags ? [...new Set([...ownTags, ...work.tags])] : ownTags;
  const authors = [...new Set([...work.authors, ...work.contributors, author].filter(Boolean))];
  return {
    id, reference: work, attachmentID: attachment.id, attachmentTitle, attachmentKey: itemKey(attachment),
    annotationID: annotation.id, annotationKey: annotation.key, page, pageIndex,
    sortIndex: annotation.annotationSortIndex || "", created, date, author, type: TYPES.includes(type) ? type : "other",
    color: colorValue(annotation.annotationColor), text, comment, tags, authors, document: work.id,
    search: searchText([text, plainComment, work.title, attachmentTitle, page, ...authors, ...tags,
      ...Object.values(work.metadata)].join("\n")),
  };
}

/** Every annotation of the attachment open in the reader, in the row shape above. No
 *  database of our own: the items are read from Zotero each time. */
export function collectDocumentAnnotations(Zotero, attachment) {
  if (!usable(attachment) || (typeof attachment.isFileAttachment === "function" && !attachment.isFileAttachment())
    || !attachment.attachmentReaderType) {
    return { reference: null, work: null, rows: [] };
  }
  const reference = referenceFor(attachment);
  if (!reference) return { reference: null, work: null, rows: [] };
  const work = bibliography(Zotero, reference);
  const attachmentTitle = attachment.id !== reference.id ? attachment.getDisplayTitle() : "";
  const rows = [];
  for (const annotation of attachment.getAnnotations()) {
    if (!usable(annotation)) continue;
    rows.push(annotationRow(Zotero, annotation, { work, attachment, attachmentTitle, includeWorkTags: false }));
  }
  return { reference, work, rows };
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
        const attachmentTitle = attachment.id !== reference.id ? attachment.getDisplayTitle() : "";
        rows.set(id, annotationRow(Zotero, annotation, { work, attachment, attachmentTitle }));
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

export function filterAnnotations(rows, { query = "", facets = {}, from = "", to = "", pages = null, comment = "" }, meanings = {}) {
  const terms = searchText(query).trim().split(/\s+/).filter(Boolean);
  return rows.filter(row => {
    if ((from || to) && (!row.date || (from && row.date < from) || (to && row.date > to))) return false;
    if (pages && pages.size && !pages.has(row.page)) return false;
    const hasComment = !!commentPlainText(row.comment).trim();
    if (comment === "with" && !hasComment) return false;
    if (comment === "without" && hasComment) return false;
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
