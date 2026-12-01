/* Nodus for Zotero — loads sidebar.css with the plugin version in its URL.
 * Gecko keeps chrome:// stylesheets in a per-session cache keyed by URL, so
 * after an in-place plugin update the previous sheet kept styling the new
 * markup until Zotero restarted (no resize line, unstyled card icons). A new
 * version means a new URL, so the current sheet always wins. bootstrap.js
 * opens sidebar.html?v=<version>. */
/* eslint-disable no-undef */
(function () {
  "use strict";
  let version = "";
  try { version = new URLSearchParams(location.search).get("v") || ""; } catch (e) {}
  const base = "chrome://nodus/content/sidebar.css";
  const link = document.createElement("link");
  link.rel = "stylesheet";
  // Should a chrome:// URL with a query ever fail to load, fall back to the
  // plain one rather than leave the panel unstyled.
  if (version) link.addEventListener("error", () => { if (link.href !== base) link.href = base; }, { once: true });
  link.href = base + (version ? "?v=" + encodeURIComponent(version) : "");
  document.head.appendChild(link);
})();
