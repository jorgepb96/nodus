/* Typed values and comparisons shared by editors, filters, and native columns. */
export const TYPES = ["text", "number", "date", "checkbox", "rating", "url", "select", "multi"];
export const COLORS = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"];
export const CHOICE_TYPES = ["select", "multi"];
export const objectKey = object => object.libraryID + ":" + object.key;
export const emptyValue = value => value == null;
export const sameValue = (left, right) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
const fold = value => String(value).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export class PropertyError extends Error {
  constructor(key) { super(key); this.key = key; }
}

export function normalizeValue(field, raw) {
  if (raw === null || raw === undefined || raw === "" || Array.isArray(raw) && !raw.length) return null;
  switch (field.type) {
    case "text":
      if (typeof raw === "string" && raw.length <= 10000) return raw.trim() || null;
      break;
    case "number":
      if ((typeof raw === "number" || typeof raw === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw.trim()))
        && Number.isFinite(Number(raw))) return Number(raw) || 0;
      break;
    case "date":
      if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        const date = new Date(raw + "T12:00:00Z");
        if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === raw && !raw.startsWith("0000")) return raw;
      }
      break;
    case "checkbox":
      if (typeof raw === "boolean") return raw;
      break;
    case "rating":
      if (typeof raw === "number" || typeof raw === "string" && /^[1-5]$/.test(raw)) {
        const rating = Number(raw);
        if (Number.isInteger(rating) && rating >= 1 && rating <= 5) return rating;
      }
      break;
    case "url":
      if (typeof raw === "string" && raw.length <= 2048) {
        try {
          const url = new URL(raw);
          if (["https:", "http:"].includes(url.protocol)) return url.href;
        } catch (_error) {}
      }
      break;
    case "select":
      if (field.options.some(option => option.id === raw)) return raw;
      break;
    case "multi":
      if (Array.isArray(raw) && raw.every(value => field.options.some(option => option.id === value))) {
        return field.options.filter(option => raw.includes(option.id)).map(option => option.id);
      }
      break;
  }
  throw new PropertyError("invalidValue");
}

export function cleanDefinition(draft) {
  const name = draft.name.trim();
  if (!name || name.length > 100) throw new PropertyError("invalidName");
  if (!TYPES.includes(draft.type)) throw new PropertyError("invalidValue");
  const options = CHOICE_TYPES.includes(draft.type)
    ? draft.options.map(option => ({ id: option.id, label: option.label.trim(), color: COLORS.includes(option.color) ? option.color : "gray" }))
    : [];
  if (CHOICE_TYPES.includes(draft.type) && !options.length) throw new PropertyError("needOptions");
  if (options.some(option => !option.label || option.label.length > 80)
    || new Set(options.map(option => fold(option.label))).size !== options.length) throw new PropertyError("duplicateOptions");
  return { id: draft.id, name, type: draft.type, scope: draft.scope || "", visible: !!draft.visible, options, prompt: draft.prompt?.trim() || "" };
}

export function pruneValue(previous, next, value) {
  if (previous.type !== next.type) return null;
  if (!CHOICE_TYPES.includes(next.type)) return value;
  const ids = new Set(next.options.map(option => option.id));
  if (next.type === "select") return ids.has(value) ? value : null;
  const remaining = next.options.filter(option => value.includes(option.id)).map(option => option.id);
  return remaining.length ? remaining : null;
}

export function operatorsFor(type) {
  const base = ["set", "empty"];
  if (type === "text" || type === "url") return ["contains", "equals", ...base];
  if (type === "multi") return ["hasOption", ...base];
  if (["number", "date", "rating"].includes(type)) return ["equals", "atLeast", "atMost", ...base];
  return ["equals", ...base];
}

export function normalizeFilter(field, operator, raw) {
  if (!operatorsFor(field.type).includes(operator)) throw new PropertyError("invalidValue");
  const type = operator === "hasOption" ? "select" : operator === "contains" ? "text" : field.type;
  const value = operator === "set" || operator === "empty" ? null
    : normalizeValue({ ...field, type }, raw);
  if (value === null && operator !== "set" && operator !== "empty") throw new PropertyError("invalidValue");
  return { field: field.id, operator, value };
}

export function matchesFilter(field, value, clause) {
  switch (clause.operator) {
    case "set": return !emptyValue(value);
    case "empty": return emptyValue(value);
    case "contains": return !emptyValue(value) && fold(value).includes(fold(clause.value));
    case "hasOption": return Array.isArray(value) && value.includes(clause.value);
    case "equals": return !emptyValue(value) && (field.type === "text" ? fold(value) === fold(clause.value) : value === clause.value);
    case "atLeast": return !emptyValue(value) && value >= clause.value;
    case "atMost": return !emptyValue(value) && value <= clause.value;
    default: return true;
  }
}

// Zotero compares custom column values as strings. Compare the sortable
// IEEE 754 representation to keep numeric order for negatives and decimals.
const float = new DataView(new ArrayBuffer(8));
function numericSortKey(value) {
  float.setFloat64(0, value);
  let result = "";
  for (let index = 0; index < 8; index++) {
    const byte = float.getUint8(index) ^ (value < 0 ? 255 : index === 0 ? 128 : 0);
    result += String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15));
  }
  return result;
}

export function choicesFor(field, value) {
  const ids = field.type === "multi" ? value || [] : [value];
  return ids.map(id => field.options.find(option => option.id === id)).filter(Boolean);
}

export function sortKey(field, value) {
  if (emptyValue(value)) return "";
  if (field.type === "number" || field.type === "rating") return numericSortKey(value);
  if (field.type === "checkbox") return value ? "b" : "a";
  if (CHOICE_TYPES.includes(field.type)) return choicesFor(field, value).map(option => option.label).join(" ");
  return String(value);
}

export function readSuggestion(field, reply) {
  let payload;
  try { payload = JSON.parse(String(reply).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")); }
  catch (_error) { throw new PropertyError("aiInvalid"); }
  if (!payload || !Object.hasOwn(payload, "value") || payload.value === null) throw new PropertyError("aiInvalid");
  const value = normalizeValue(field, payload.value);
  if (value === null) throw new PropertyError("aiInvalid");
  return value;
}
