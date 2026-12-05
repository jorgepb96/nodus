/* Resolve sidebar.css within the versioned chrome package so an in-place
 * upgrade cannot reuse the previous sidebar's stylesheet. */
/* eslint-disable no-undef */
(function () {
  "use strict";
  const base = "chrome://nodus/content/sidebar.css";
  const source = new URL("sidebar.css", document.currentScript.src).href;
  const version = new URLSearchParams(location.search).get("v");
  const fallbacks = [...new Set([source, version ? base + "?v=" + encodeURIComponent(version) : base, base])];
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = fallbacks.shift();
  link.addEventListener("error", () => {
    if (fallbacks.length) link.href = fallbacks.shift();
  });
  document.head.appendChild(link);
})();
