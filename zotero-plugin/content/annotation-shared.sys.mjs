/* Nodus for Zotero — pieces shared by the Annotation Center, Reading Notes and the
 * reader's Nodus selection popup.
 *
 * Zotero keeps an annotation comment as *text with a tiny HTML subset*: `<b>`, `<i>`,
 * `<sub>`, `<sup>` and line breaks (`/resource/reader/reader.js`, supportedFormats).
 * Everything here reads and writes exactly that dialect, so a comment edited in Nodus is
 * the same annotation comment Zotero's own editor sees — no parallel format, no field.
 *
 * The module is DOM-only (no Zotero import) so the sidebar, the reader popup and a test
 * can use it, and so nothing is persisted outside the annotation item itself.
 */
const HTML = "http://www.w3.org/1999/xhtml";
const FORMATS = { b: "b", strong: "b", i: "i", em: "i", sub: "sub", sup: "sup" };
const TAG_RE = /<(\/?)(b|i|sub|sup|br)\s*\/?>/gi;
const EDITOR_STYLE_ID = "nodus-rich-editor-style";

export function element(doc, tag, className = "", text) {
  const node = doc.createElementNS(HTML, tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function swatch(doc, color) {
  const dot = element(doc, "span", "nd-annotation-swatch");
  dot.style.backgroundColor = color;
  dot.setAttribute("aria-hidden", "true");
  return dot;
}

export function hexToRgba(hex, alpha = 1) {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ""));
  if (!match) return `rgba(128, 128, 128, ${alpha})`;
  return `rgba(${parseInt(match[1], 16)}, ${parseInt(match[2], 16)}, ${parseInt(match[3], 16)}, ${alpha})`;
}

/** The plain words of a comment, for search and for evidence text. */
export function commentPlainText(text) {
  return String(text ?? "")
    .replace(/<\s*br\s*\/?>/gi, " ")
    .replace(/<\/?(?:b|strong|i|em|sub|sup)\s*>/gi, "")
    .replace(/\r\n?/g, "\n");
}

/** Render Zotero's comment dialect into a container, with text nodes only: an unknown
 *  tag stays visible as text, exactly as Zotero's own comment editor shows it. */
export function renderComment(doc, container, text) {
  container.replaceChildren();
  const stack = [];
  const append = (node) => (stack.length ? stack[stack.length - 1].append(node) : container.append(node));
  const appendText = (value) => {
    if (!value) return;
    const parts = String(value).split("\n");
    parts.forEach((part, index) => {
      if (index) append(doc.createElement("br"));
      if (part) append(doc.createTextNode(part));
    });
  };
  const source = String(text ?? "");
  const lower = source.toLowerCase();
  let last = 0;
  TAG_RE.lastIndex = 0;
  let match;
  while ((match = TAG_RE.exec(source))) {
    appendText(source.slice(last, match.index));
    last = TAG_RE.lastIndex;
    const closing = !!match[1];
    const tag = match[2].toLowerCase();
    if (tag === "br") { append(doc.createElement("br")); continue; }
    if (!closing) {
      // An opening tag with no closing one is text in Zotero; keep it that way.
      if (lower.indexOf("</" + tag + ">", last) < 0) { appendText(match[0]); continue; }
      const node = doc.createElement(tag);
      append(node);
      stack.push(node);
      continue;
    }
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].nodeName.toLowerCase() === tag) { stack.length = i; break; }
    }
  }
  appendText(source.slice(last));
  return container;
}

/** The contenteditable's DOM back to Zotero's comment dialect. */
export function serializeComment(root) {
  const state = { text: "" };
  const newline = () => { if (state.text && !state.text.endsWith("\n")) state.text += "\n"; };
  const walk = (node) => {
    if (node.nodeType === 3) { state.text += String(node.nodeValue ?? "").replace(/\u00a0/g, " "); return; }
    if (node.nodeType !== 1) return;
    const tag = String(node.nodeName || "").toLowerCase();
    if (tag === "br") { state.text += "\n"; return; }
    if (tag === "div" || tag === "p" || tag === "li") {
      newline();
      for (const child of node.childNodes) walk(child);
      newline();
      return;
    }
    const format = FORMATS[tag];
    if (format) {
      const start = state.text.length;
      for (const child of node.childNodes) walk(child);
      const inner = state.text.slice(start);
      if (inner.trim()) state.text = state.text.slice(0, start) + "<" + format + ">" + inner + "</" + format + ">";
      return;
    }
    for (const child of node.childNodes) walk(child);
  };
  for (const child of root.childNodes) walk(child);
  return state.text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const EDITOR_CSS = `
.nd-rich { display: flex; flex-direction: column; gap: 4px; min-width: 0; color: inherit; }
.nd-rich-bar { display: flex; flex-wrap: wrap; gap: 2px; }
.nd-rich-btn { box-sizing: border-box; width: 25px; height: 23px; padding: 0; border: 1px solid transparent; border-radius: 5px; background: transparent; color: inherit; font: inherit; font-size: 12px; line-height: 1; cursor: pointer; opacity: .82; }
.nd-rich-btn:hover, .nd-rich-btn:focus-visible { border-color: rgba(128,128,128,.45); background: rgba(128,128,128,.12); opacity: 1; outline: none; }
.nd-rich-input { box-sizing: border-box; min-height: 64px; max-height: 180px; overflow: auto; padding: 6px 8px; border: 1px solid rgba(128,128,128,.38); border-radius: 7px; background: transparent; color: inherit; font-family: inherit; font-size: 12.5px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; outline: none; }
.nd-rich-input:focus { border-color: rgba(128,128,128,.7); }
.nd-rich-input:empty::before { content: attr(data-placeholder); color: rgba(128,128,128,.95); pointer-events: none; }
.nd-rich-input b, .nd-rich-input strong { font-weight: 700; }
.nd-rich-input i, .nd-rich-input em { font-style: italic; }
`;

function ensureEditorStyle(doc) {
  try {
    if (doc.getElementById(EDITOR_STYLE_ID)) return;
    const style = doc.createElement("style");
    style.id = EDITOR_STYLE_ID;
    style.textContent = EDITOR_CSS;
    (doc.head || doc.documentElement).append(style);
  } catch { /* a non-DOM document in a test: the editor still works */ }
}

const DEFAULT_LABELS = {
  bold: "Bold", italic: "Italic", subscript: "Subscript", superscript: "Superscript", removeFormat: "Remove formatting",
};

/**
 * A small rich-text editor for Zotero annotation comments: bold, italic, sub- and
 * superscript, the four formats Zotero itself supports. `getValue()` returns the exact
 * dialect Zotero stores; `setValue()` renders one back into the editor.
 */
export function createRichEditor(doc, { value = "", placeholder = "", ariaLabel = "", labels = {} } = {}) {
  ensureEditorStyle(doc);
  const wrap = element(doc, "div", "nd-rich");
  const bar = element(doc, "div", "nd-rich-bar");
  const input = element(doc, "div", "nd-rich-input");
  input.contentEditable = "true";
  input.setAttribute("role", "textbox");
  input.setAttribute("aria-multiline", "true");
  input.setAttribute("data-placeholder", placeholder);
  if (ariaLabel) input.setAttribute("aria-label", ariaLabel);
  renderComment(doc, input, value);
  const text = { ...DEFAULT_LABELS, ...labels };
  const actions = [
    ["bold", "<b>B</b>", text.bold],
    ["italic", "<i>I</i>", text.italic],
    ["subscript", "X<sub>2</sub>", text.subscript],
    ["superscript", "X<sup>2</sup>", text.superscript],
    ["removeformat", "T<sub>x</sub>", text.removeFormat],
  ];
  for (const [command, icon, label] of actions) {
    const button = element(doc, "button", "nd-rich-btn");
    button.type = "button";
    button.innerHTML = icon;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      try { input.focus(); doc.execCommand(command, false, null); } catch { /* older Gecko */ }
    });
    bar.append(button);
  }
  wrap.append(bar, input);
  return {
    element: wrap, input, toolbar: bar,
    focus: () => { try { input.focus(); } catch { /* detached */ } },
    getValue: () => serializeComment(input),
    setValue: (textValue) => renderComment(doc, input, textValue),
    isEmpty: () => !serializeComment(input).trim(),
  };
}

/** Images of image/ink annotations, rendered on demand and cached by Zotero. */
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

/** Go to the annotation in Zotero's reader, opening the document if it is closed. */
export async function openAnnotation(Zotero, win, row) {
  const attachment = Zotero.Items.get(row.attachmentID);
  if (!attachment || attachment.deleted) throw new Error("Missing attachment");
  const location = { annotationID: row.annotationKey || row.key };
  if (await attachment.fileExists()) await Zotero.Reader.open(attachment.id, location);
  else await win.ZoteroPane.viewAttachment(attachment.id, null, false, { location });
}

export const AnnotationShared = {
  element, swatch, hexToRgba, commentPlainText, renderComment, serializeComment,
  createRichEditor, annotationImageLoader, openAnnotation, EDITOR_STYLE_ID,
};
