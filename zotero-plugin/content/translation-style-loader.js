/* Nodus for Zotero — loads translation-center.css with the plugin version in its URL, so an
 * in-place update never styles the new window with the previous session's cached sheet
 * (the same reason as style-loader.js for the sidebar). */
/* eslint-disable no-undef */
(function () {
  "use strict";
  let version = "";
  try { version = new URLSearchParams(location.search).get("v") || ""; } catch (e) {}
  const base = "chrome://nodus/content/translation-center.css";
  const link = document.createElement("link");
  link.rel = "stylesheet";
  if (version) link.addEventListener("error", () => { if (link.href !== base) link.href = base; }, { once: true });
  link.href = base + (version ? "?v=" + encodeURIComponent(version) : "");
  document.head.appendChild(link);
})();
