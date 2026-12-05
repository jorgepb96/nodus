// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Notepad renders HTML that comes from notes (raw blocks, annotation text,
 * formatted citations) inside a chrome-privileged Zotero document. Nothing in
 * it may run: elements and attributes outside a small allowlist are dropped.
 */
const BLOCKED = new Set(['script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'link', 'meta', 'base', 'form', 'input', 'button', 'select', 'textarea', 'option', 'svg', 'math', 'template', 'audio', 'video', 'source', 'track', 'canvas', 'xul', 'browser', 'noscript', 'applet']);
const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'srcset', 'background', 'poster', 'cite', 'data']);
const SAFE_URL = /^(?:https?:|mailto:|zotero:|#|data:image\/(?:png|jpe?g|gif|webp);|blob:)/i;

export function sanitizeInto(root: ParentNode) {
  const walk = (node: ParentNode) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 8) { child.remove(); continue; }
      if (child.nodeType !== 1) continue;
      const element = child as Element;
      if (BLOCKED.has(element.localName)) { element.remove(); continue; }
      for (const attribute of [...element.attributes]) {
        const name = attribute.name.toLowerCase();
        if (name.startsWith('on') || name === 'style' && /url\s*\(|expression|-moz-binding/i.test(attribute.value)) element.removeAttribute(attribute.name);
        else if (URL_ATTRIBUTES.has(name) && !SAFE_URL.test(attribute.value.trim())) element.removeAttribute(attribute.name);
      }
      walk(element);
    }
  };
  walk(root);
}

export function safeHtml(html: string): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body>${html}`, 'text/html');
  sanitizeInto(doc.body);
  return doc.body.innerHTML;
}

export function plainText(html: string): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body>${html}`, 'text/html');
  return doc.body.textContent ?? '';
}
