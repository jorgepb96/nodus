// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Floating UI's overflow-ancestor walk in a Zotero chrome iframe.
 *
 * getOverflowAncestors() expects an Element. BlockNote's menus pass a Range or a
 * Window while they measure, and walking the parent frame reaches the chrome
 * <browser> again, so Gecko recurses until the stack overflows ("too much
 * recursion") and the whole Notepad unmounts.
 *
 * Keep the library behaviour inside this frame with an Element start, and never
 * cross into the parent chrome window from here.
 */
// @ts-ignore: the package ships plain ESM without types for this deep path.
import * as real from '../../../../node_modules/@floating-ui/utils/dist/floating-ui.utils.dom.esm.js';

function elementFor(node: any): any {
  if (!node) return null;
  if (node.nodeType === 1) return node;
  if (node.nodeType === 9) return node.documentElement || null;
  if (node.nodeType === 11) return node.host || node.ownerDocument?.documentElement || null;
  if (node.startContainer) {
    const start = node.startContainer;
    return start.nodeType === 1 ? start : start.parentElement;
  }
  if (node.window === node) return node.document?.documentElement || null;
  return node.ownerDocument?.documentElement || null;
}

export function getOverflowAncestors(node: any, list: any[] = [], _traverseIframes = true) {
  const element = elementFor(node);
  if (!element) return list;
  try {
    return real.getOverflowAncestors(element, list, false);
  } catch (e) {
    return list;
  }
}

// @ts-ignore: plain ESM without declarations.
export * from '../../../../node_modules/@floating-ui/utils/dist/floating-ui.utils.dom.esm.js';
