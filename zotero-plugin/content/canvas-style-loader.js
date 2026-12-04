/* SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Nodus for Zotero — loads the Research Canvas sheet with the plugin version in its URL, so an
 * in-place update never styles a new window with the previous session's cached sheet
 * (the same reason as translation-style-loader.js).
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  let version = "";
  try { version = new URLSearchParams(location.search).get("v") || ""; } catch (e) {}
  const sheet = (document.currentScript && document.currentScript.dataset.sheet) || "research-canvas.css";
  const base = "chrome://nodus/content/" + sheet;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  if (version) link.addEventListener("error", () => { if (link.href !== base) link.href = base; }, { once: true });
  link.href = base + (version ? "?v=" + encodeURIComponent(version) : "");
  document.head.appendChild(link);
})();
