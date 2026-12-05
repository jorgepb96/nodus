// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/* eslint-disable no-undef */
import { openZip, ZipWriter } from "./backup-zip.sys.mjs";
import { EPUB_BATCH_CHARS, EPUB_BATCH_FRAGMENTS, parsePageRange } from "./translation-core.sys.mjs";

const MIME = "application/epub+zip";
const XHTML = "http://www.w3.org/1999/xhtml";
const XML = "http://www.w3.org/XML/1998/namespace";
const SKIP = "script, style, noscript, template, pre, code, math, svg, [translate=no], [hidden], [aria-hidden=true]";

function entryPath(base, href) {
  const origin = "https://epub.invalid";
  const relativeTo = origin + "/" + base.split("/").map(encodeURIComponent).join("/");
  const url = new URL(href, relativeTo);
  if (url.origin !== origin) return "";
  return decodeURIComponent(url.pathname.slice(1));
}

function parseXml(env, bytes) {
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le"
    : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
  const doc = new env.DOMParser().parseFromString(new TextDecoder(encoding).decode(bytes), "application/xml");
  if (doc.documentElement?.localName === "parsererror") throw new Error("TR_EPUB_INVALID");
  return doc;
}

async function openBook(path, env) {
  const { size } = await IOUtils.stat(path);
  const zip = await openZip((offset, maxBytes) => IOUtils.read(path, { offset, maxBytes }), size, { env });
  const read = async (name) => {
    const entry = zip.find(name);
    if (!entry || entry.size > 24 * 1024 * 1024) throw new Error("TR_EPUB_INVALID");
    return parseXml(env, await zip.readEntry(entry));
  };
  const container = await read("META-INF/container.xml");
  const packagePath = container.querySelector("rootfile")?.getAttribute("full-path");
  if (!packagePath) throw new Error("TR_EPUB_INVALID");
  const pkg = await read(packagePath);
  const resources = new Map(Array.from(pkg.querySelectorAll("manifest > item"), (item) => [item.id || item.getAttribute("id"), item]));
  const spine = [];
  for (const ref of pkg.querySelectorAll("spine > itemref")) {
    if (ref.getAttribute("linear") === "no") continue;
    const item = resources.get(ref.getAttribute("idref"));
    if (!item || item.getAttribute("media-type") !== "application/xhtml+xml") continue;
    const name = entryPath(packagePath, item.getAttribute("href") || "");
    if (name && zip.find(name) && !spine.includes(name)) spine.push(name);
  }
  if (!spine.length) throw new Error("TR_EPUB_INVALID");
  return { zip, read, spine, packagePath, pkg };
}

function textNodes(doc) {
  const body = doc.getElementsByTagNameNS(XHTML, "body")[0];
  if (!body) return [];
  const walker = doc.createTreeWalker(body, 4);
  const nodes = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (/\p{L}/u.test(node.data) && !node.parentElement?.closest(SKIP)) nodes.push(node);
  }
  return nodes;
}

export async function inspectEpub(path, env, pages = "") {
  const book = await openBook(path, env);
  const chars = [], blocks = [], toc = [];
  const selected = pages ? new Set(parsePageRange(pages, book.spine.length).pages || []) : null;
  let sample = "";
  for (const [pageIndex, name] of book.spine.entries()) {
    const doc = await book.read(name);
    const nodes = textNodes(doc);
    chars.push(nodes.reduce((total, node) => total + node.data.trim().length, 0));
    blocks.push(nodes.length);
    const heading = doc.querySelector("h1, h2, h3")?.textContent.trim() || doc.querySelector("title")?.textContent.trim();
    toc.push({ title: heading || PathUtils.filename(name), level: 1, pageIndex });
    if ((!selected || selected.has(pageIndex + 1)) && sample.length < 6000) sample += " " + nodes.map((node) => node.data.trim()).join(" ").slice(0, 6000 - sample.length);
  }
  const language = book.pkg.getElementsByTagNameNS("http://purl.org/dc/elements/1.1/", "language")[0]?.textContent.trim();
  return { source: "epub", pages: book.spine.length, chars, blocks, sample: sample.trim(), toc, language, scannedPages: [], approximate: true };
}

// Keep the original nodes, including links, emphasis and note calls. The provider
// returns a string for each fragment, while XMLSerializer handles all escaping.
async function translateNodes(nodes, translate) {
  const fragments = [];
  for (const node of nodes) {
    const value = node.data;
    let offset = 0;
    while (offset < value.length) {
      let end = Math.min(value.length, offset + 1600);
      if (end < value.length) {
        const boundary = value.lastIndexOf(" ", end);
        if (boundary > offset + 800) end = boundary + 1;
        if (/[\uD800-\uDBFF]/.test(value[end - 1])) end--;
      }
      const chunk = value.slice(offset, end);
      const leading = /^\s*/.exec(chunk)[0];
      const trailing = /\s*$/.exec(chunk)[0];
      const text = chunk.trim();
      if (/\p{L}/u.test(text)) fragments.push({ node, offset: offset + leading.length, length: chunk.length - leading.length - trailing.length, text });
      offset = end;
    }
  }
  const replacements = new Map();
  for (let i = 0; i < fragments.length;) {
    let end = i, chars = 0;
    while (end < fragments.length && end - i < EPUB_BATCH_FRAGMENTS && chars + fragments[end].text.length <= EPUB_BATCH_CHARS) chars += fragments[end++].text.length;
    const batch = fragments.slice(i, end);
    const values = await translate(batch.map((part) => part.text));
    for (const [index, part] of batch.entries()) {
      const list = replacements.get(part.node) || [];
      list.push({ ...part, value: values[index] });
      replacements.set(part.node, list);
    }
    i = end;
  }
  for (const [node, edits] of replacements) {
    let value = node.data;
    for (const { offset, length, value: translated } of edits.reverse()) {
      value = value.slice(0, offset) + translated + value.slice(offset + length);
    }
    node.data = value;
  }
  return fragments.length;
}

export async function translateEpub({ input, output, pages, target, env, translate, onProgress, signal }) {
  const book = await openBook(input, env);
  const range = pages ? parsePageRange(pages, book.spine.length) : { ok: true, pages: book.spine.map((_, i) => i + 1) };
  if (!range.ok) throw new Error("TR_EPUB_SCOPE");
  const selected = new Set(range.pages.map((position) => book.spine[position - 1]));
  const serializer = new env.XMLSerializer();
  let completed = 0, translated = 0;
  await IOUtils.write(output, new Uint8Array(0));
  const writer = new ZipWriter((bytes) => IOUtils.write(output, bytes, { mode: "append" }), { env });
  // OCF requires the uncompressed mimetype to be the first file.
  await writer.add("mimetype", MIME, { compress: false });
  for (const entry of book.zip.entries) {
    signal.throwIfAborted();
    if (entry.dir || entry.name === "mimetype") continue;
    if (selected.has(entry.name)) {
      const doc = await book.read(entry.name);
      const n = await translateNodes(textNodes(doc), translate);
      if (n) {
        translated += n;
        doc.documentElement.setAttribute("lang", target);
        doc.documentElement.setAttributeNS(XML, "xml:lang", target);
      }
      await writer.add(entry.name, serializer.serializeToString(doc));
      onProgress(++completed, selected.size);
    } else if (entry.name === book.packagePath && selected.size === book.spine.length) {
      const language = book.pkg.getElementsByTagNameNS("http://purl.org/dc/elements/1.1/", "language")[0];
      if (language) language.textContent = target;
      await writer.add(entry.name, serializer.serializeToString(book.pkg));
    } else {
      await writer.add(entry.name, await book.zip.readEntry(entry));
    }
  }
  if (!translated) throw new Error("TR_EPUB_EMPTY");
  await writer.finish();
  return { sections: selected.size };
}
