/* Nodus for Zotero — tiny Markdown renderer. No dependencies, no innerHTML with
 * model output: `parse` is a pure text→tokens function (unit-tested), `render`
 * walks the tokens and builds DOM nodes, so everything is XSS-safe by
 * construction. Nodus citation tokens ([[p:..]], [[idea:..]], …) are parsed as
 * inline spans and turned into clickable chips via a caller-supplied `citeFn`.
 * Exposed as window.NodusMarkdown.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";
  // Self-contained import (like agent.js/store.js) so the link handler below
  // never depends on sidebar.js's script-scoped `Zotero` binding being loaded.
  const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");

  // Only `*`/`**` emphasis (not `_`): underscores routinely appear inside
  // snake_case identifiers, file names and URLs in academic/code text and must
  // not be mangled into italics.
  const INLINE = [
    { type: "cite", re: /\[\[(e|p|idea|zotero|gap):([^\]|]+?)(?:\|([^\]]+?))?\]\]/ },
    { type: "code", re: /`([^`]+)`/ },
    { type: "strong", re: /\*\*([\s\S]+?)\*\*/ },
    { type: "em", re: /\*(?!\s)([\s\S]+?)(?<!\s)\*/ },
    { type: "link", re: /\[([^\]]+)\]\(([^)\s]+)\)/ },
  ];

  function parseInline(text) {
    const out = [];
    let s = String(text == null ? "" : text);
    while (s) {
      let best = null;
      for (const p of INLINE) {
        const m = p.re.exec(s);
        if (m && (best === null || m.index < best.m.index)) best = { p, m };
      }
      if (!best) { out.push({ type: "text", value: s }); break; }
      const m = best.m;
      if (m.index > 0) out.push({ type: "text", value: s.slice(0, m.index) });
      if (best.p.type === "cite") out.push({ type: "cite", kind: m[1], id: (m[2] || "").trim(), label: m[3] });
      else if (best.p.type === "code") out.push({ type: "code", value: m[1] });
      else if (best.p.type === "link") out.push({ type: "link", href: m[2], children: parseInline(m[1]) });
      else out.push({ type: best.p.type, children: parseInline(m[1]) });
      s = s.slice(m.index + m[0].length);
    }
    return out;
  }

  function safeExternalUrl(value) {
    const href = String(value || "").trim();
    return /^https:\/\/[^\s]+$/i.test(href) ? href : "";
  }

  function isBlockStart(line) {
    return (
      /^\s*```/.test(line) ||
      /^\s{0,3}#{1,6}\s+/.test(line) ||
      /^\s*([-*_])(\s*\1){2,}\s*$/.test(line) ||
      /^\s*>\s?/.test(line) ||
      /^\s*([-*+]|\d+[.)])\s+/.test(line)
    );
  }

  // text → array of block tokens. Pure (no DOM). Covers what chat models emit:
  // headings, fenced code, blockquotes, ordered/unordered lists, hr, paragraphs.
  function parse(text) {
    const lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n");
    const blocks = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const fence = line.match(/^\s*```(.*)$/);
      if (fence) {
        const buf = [];
        i++;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
        // `closed` is false while a streamed answer is still inside the fence:
        // figures render only once their source is complete.
        const closed = i < lines.length;
        i++; // closing fence (or EOF)
        blocks.push({ type: "code", text: buf.join("\n"), lang: String(fence[1] || "").trim().toLowerCase(), closed });
        continue;
      }
      if (/^\s*$/.test(line)) { i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { blocks.push({ type: "hr" }); i++; continue; }
      const h = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
      if (h) { blocks.push({ type: "heading", level: h[1].length, inline: parseInline(h[2].replace(/\s+#+\s*$/, "")) }); i++; continue; }
      if (/^\s*>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, "")); i++; }
        blocks.push({ type: "blockquote", inline: parseInline(buf.join("\n")) });
        continue;
      }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
        const ordered = /^\s*\d+[.)]\s+/.test(line);
        const items = [];
        while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
          items.push(parseInline(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, "")));
          i++;
        }
        blocks.push({ type: "list", ordered, items });
        continue;
      }
      const buf = [line];
      i++;
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !isBlockStart(lines[i])) { buf.push(lines[i]); i++; }
      blocks.push({ type: "paragraph", inline: parseInline(buf.join("\n")) });
    }
    return blocks;
  }

  // ---- figures: ```chart (JSON spec, drawn here) and ```svg (model-drawn) ----
  // Both end up as an <img> with a data: URI. An SVG loaded as an image runs
  // no script and fetches nothing, so model output never touches this
  // privileged document's DOM.
  const PALETTE = ["#7c3aed", "#0ea5e9", "#f59e0b", "#10b981", "#ef4444", "#ec4899", "#64748b", "#84cc16"];
  function escAttr(v) { return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function clip(s, n) { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function fmtNum(v) {
    const a = Math.abs(v);
    if (a >= 1e9) return +(v / 1e9).toFixed(1) + "B";
    if (a >= 1e6) return +(v / 1e6).toFixed(1) + "M";
    if (a >= 1e4) return +(v / 1e3).toFixed(1) + "k";
    return String(+v.toFixed(2));
  }
  function niceStep(x) {
    if (!(x > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(x))); const f = x / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }
  // spec: {type:"bar"|"line"|"pie", title, labels:[…], series:[{name, data:[…]}]}
  // or {type, title, data:[{label, value}]}. Returns "" when unusable.
  function chartSvg(spec) {
    if (!spec || typeof spec !== "object") return "";
    const type = /line/.test(String(spec.type || "")) ? "line" : /pie|donut|doughnut/.test(String(spec.type || "")) ? "pie" : "bar";
    let labels = Array.isArray(spec.labels) ? spec.labels.map((l) => String(l)) : [];
    let series = Array.isArray(spec.series) ? spec.series : [];
    if (!series.length && Array.isArray(spec.data)) {
      if (spec.data.length && spec.data.every((d) => d && typeof d === "object")) {
        labels = spec.data.map((d) => String(d.label != null ? d.label : d.name != null ? d.name : ""));
        series = [{ name: "", data: spec.data.map((d) => d.value != null ? d.value : d.y) }];
      } else series = [{ name: "", data: spec.data }];
    }
    series = series.slice(0, 8).map((x) => ({ name: String((x && x.name) || ""), data: (Array.isArray(x && x.data) ? x.data : []).slice(0, 60).map(Number) }));
    const n = Math.max(0, labels.length, ...series.map((x) => x.data.length));
    const values = series.flatMap((x) => x.data).filter((v) => Number.isFinite(v));
    if (!n || !values.length) return "";
    labels = Array.from({ length: Math.min(n, 60) }, (_, i) => labels[i] != null ? labels[i] : String(i + 1));
    // Sized for a ~300–450px sidebar so 12px text stays legible when scaled.
    const W = 400, H = 280, FG = "#4b5563", GRID = "#e5e7eb";
    const title = spec.title ? clip(spec.title, 52) : "";
    const out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" font-family="-apple-system, Segoe UI, sans-serif" font-size="12">',
      '<rect width="' + W + '" height="' + H + '" fill="#ffffff"/>'];
    if (title) out.push('<text x="' + W / 2 + '" y="20" text-anchor="middle" font-size="14" font-weight="600" fill="#1f2430">' + escAttr(title) + "</text>");
    const top = title ? 34 : 14;
    const named = series.filter((x) => x.name);
    if (type === "pie") {
      const data = series[0].data.map((v, i) => ({ v: Number.isFinite(v) && v > 0 ? v : 0, label: labels[i] })).filter((d) => d.v > 0);
      const total = data.reduce((a, d) => a + d.v, 0);
      if (!total) return "";
      const cx = 105, cy = top + (H - top) / 2, r = Math.min(95, (H - top) / 2 - 10);
      let ang = -Math.PI / 2;
      data.forEach((d, i) => {
        const color = PALETTE[i % PALETTE.length];
        const a2 = ang + (d.v / total) * Math.PI * 2;
        if (data.length === 1) out.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + color + '"/>');
        else {
          const large = a2 - ang > Math.PI ? 1 : 0;
          const p = (a) => (cx + r * Math.cos(a)).toFixed(1) + " " + (cy + r * Math.sin(a)).toFixed(1);
          out.push('<path d="M' + cx + " " + cy + " L" + p(ang) + " A" + r + " " + r + " 0 " + large + " 1 " + p(a2) + ' Z" fill="' + color + '" stroke="#fff" stroke-width="1.5"/>');
        }
        ang = a2;
      });
      data.slice(0, 12).forEach((d, i) => {
        const y = top + 14 + i * 20;
        out.push('<rect x="212" y="' + (y - 9) + '" width="11" height="11" rx="2" fill="' + PALETTE[i % PALETTE.length] + '"/>');
        out.push('<text x="228" y="' + y + '" fill="' + FG + '">' + escAttr(clip(d.label, 16) + " · " + fmtNum(d.v) + " (" + Math.round((d.v / total) * 100) + "%)") + "</text>");
      });
      out.push("</svg>");
      return out.join("");
    }
    const legendH = named.length > 1 ? 18 : 0;
    const L = 44, R = W - 10, T = top + legendH, B = H - 30;
    let lo = Math.min(0, ...values), hi = Math.max(0, ...values);
    if (lo === hi) hi = lo + 1;
    const step = niceStep((hi - lo) / 4);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const y = (v) => B - ((v - lo) / (hi - lo)) * (B - T);
    for (let v = lo; v <= hi + step / 2; v += step) {
      out.push('<line x1="' + L + '" x2="' + R + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" stroke="' + (Math.abs(v) < step / 1e6 ? "#9ca3af" : GRID) + '"/>');
      out.push('<text x="' + (L - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end" fill="' + FG + '">' + escAttr(fmtNum(v)) + "</text>");
    }
    const slot = (R - L) / labels.length;
    const every = Math.max(1, Math.ceil(labels.length / 10));
    labels.forEach((lab, i) => {
      if (i % every) return;
      out.push('<text x="' + (L + slot * (i + 0.5)).toFixed(1) + '" y="' + (B + 16) + '" text-anchor="middle" fill="' + FG + '">' + escAttr(clip(lab, Math.max(5, Math.floor(slot * every / 7)))) + "</text>");
    });
    if (type === "bar") {
      const gw = slot * 0.75, bw = gw / series.length;
      series.forEach((x, si) => x.data.forEach((v, i) => {
        if (!Number.isFinite(v) || i >= labels.length) return;
        const x0 = L + slot * i + (slot - gw) / 2 + bw * si, y0 = y(Math.max(0, v)), y1 = y(Math.min(0, v));
        out.push('<rect x="' + x0.toFixed(1) + '" y="' + y0.toFixed(1) + '" width="' + Math.max(1, bw - 2).toFixed(1) + '" height="' + Math.max(0.5, y1 - y0).toFixed(1) + '" rx="2" fill="' + PALETTE[si % PALETTE.length] + '"/>');
      }));
    } else {
      series.forEach((x, si) => {
        const color = PALETTE[si % PALETTE.length];
        const pts = x.data.map((v, i) => Number.isFinite(v) && i < labels.length ? (L + slot * (i + 0.5)).toFixed(1) + "," + y(v).toFixed(1) : null).filter(Boolean);
        if (pts.length > 1) out.push('<polyline points="' + pts.join(" ") + '" fill="none" stroke="' + color + '" stroke-width="2.2" stroke-linejoin="round"/>');
        pts.forEach((pt) => { const [px, py] = pt.split(","); out.push('<circle cx="' + px + '" cy="' + py + '" r="3" fill="' + color + '"/>'); });
      });
    }
    if (legendH) {
      let lx = L;
      named.forEach((x) => {
        const si = series.indexOf(x);
        out.push('<rect x="' + lx + '" y="' + (top + 1) + '" width="11" height="11" rx="2" fill="' + PALETTE[si % PALETTE.length] + '"/>');
        const label = clip(x.name, 22);
        out.push('<text x="' + (lx + 15) + '" y="' + (top + 11) + '" fill="' + FG + '">' + escAttr(label) + "</text>");
        lx += 30 + label.length * 7;
      });
    }
    out.push("</svg>");
    return out.join("");
  }
  // Model-drawn SVG: accept only a single <svg> document of reasonable size.
  function cleanSvg(text) {
    const src = String(text == null ? "" : text).trim().replace(/^<\?xml[^>]*\?>\s*/i, "");
    if (src.length > 200000 || !/^<svg[\s>]/i.test(src) || !/<\/svg>\s*$/i.test(src)) return "";
    return /^<svg[^>]*\sxmlns=/i.test(src) ? src : src.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  // The SVG source for a fenced block, or "" when it isn't a (complete) figure.
  function figureSvg(b) {
    if (!b || b.type !== "code" || !b.closed) return "";
    if (b.lang === "chart" || b.lang === "nodus-chart") {
      try { return chartSvg(JSON.parse(b.text)); } catch (e) { return ""; }
    }
    if (b.lang === "svg" || ((b.lang === "xml" || b.lang === "html" || !b.lang) && /^\s*<svg[\s>]/i.test(b.text))) return cleanSvg(b.text);
    return "";
  }

  // ---- DOM rendering ----
  function renderInline(doc, spans, parent, citeFn) {
    for (const sp of spans) {
      if (sp.type === "text") { parent.appendChild(doc.createTextNode(sp.value)); continue; }
      if (sp.type === "cite") {
        const chip = citeFn ? citeFn(sp.kind, sp.id, sp.label) : null;
        parent.appendChild(chip || doc.createTextNode(sp.label || sp.id || ""));
        continue;
      }
      if (sp.type === "code") { const c = doc.createElement("code"); c.className = "nd-md-code"; c.textContent = sp.value; parent.appendChild(c); continue; }
      if (sp.type === "link") {
        const href = safeExternalUrl(sp.href);
        if (!href) { renderInline(doc, sp.children, parent, citeFn); continue; }
        const a = doc.createElement("a");
        a.className = "nd-md-link";
        a.setAttribute("href", href);
        // Open externally: chrome:// docs can't navigate to http in place.
        a.addEventListener("click", (e) => { e.preventDefault(); try { Zotero.launchURL(href); } catch (x) {} });
        renderInline(doc, sp.children, a, citeFn);
        parent.appendChild(a);
        continue;
      }
      const tag = sp.type === "strong" ? "strong" : "em";
      const node = doc.createElement(tag);
      renderInline(doc, sp.children, node, citeFn);
      parent.appendChild(node);
    }
  }

  function renderBlock(doc, b, citeFn) {
    if (b.type === "heading") { const h = doc.createElement("h" + Math.min(6, b.level)); h.className = "nd-md-h"; renderInline(doc, b.inline, h, citeFn); return h; }
    const svg = figureSvg(b);
    if (svg) {
      const fig = doc.createElement("div"); fig.className = "nd-md-figure";
      const img = doc.createElement("img");
      img.setAttribute("alt", b.lang === "svg" ? "SVG" : "Chart");
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      fig.appendChild(img);
      return fig;
    }
    if (b.type === "code" && !b.closed && /^(chart|nodus-chart|svg)$/.test(b.lang || "")) {
      const wait = doc.createElement("div"); wait.className = "nd-md-figure nd-md-figure--pending"; wait.textContent = "…";
      return wait;
    }
    if (b.type === "code") { const pre = doc.createElement("pre"); pre.className = "nd-md-pre"; const code = doc.createElement("code"); code.textContent = b.text; pre.appendChild(code); return pre; }
    if (b.type === "hr") { const hr = doc.createElement("hr"); hr.className = "nd-md-hr"; return hr; }
    if (b.type === "blockquote") { const q = doc.createElement("blockquote"); q.className = "nd-md-quote"; renderInline(doc, b.inline, q, citeFn); return q; }
    if (b.type === "list") {
      const list = doc.createElement(b.ordered ? "ol" : "ul");
      list.className = "nd-md-list";
      for (const item of b.items) { const li = doc.createElement("li"); renderInline(doc, item, li, citeFn); list.appendChild(li); }
      return list;
    }
    const p = doc.createElement("p");
    p.className = "nd-md-p";
    renderInline(doc, b.inline, p, citeFn);
    return p;
  }

  // Clears `container` and renders `text` as formatted markdown. `citeFn(kind,
  // id, label)` should return a DOM node for a Nodus citation chip (or null).
  function render(container, text, citeFn) {
    const doc = container.ownerDocument || document;
    container.textContent = "";
    for (const b of parse(text)) container.appendChild(renderBlock(doc, b, citeFn));
  }

  // ---- HTML serialization (for Zotero notes) ----
  // Same tokens, emitted as an escaped HTML string limited to the tags Zotero
  // notes keep. Citation chips become their readable label in brackets.
  function escHtml(v) { return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function inlineHtml(spans) {
    let out = "";
    for (const sp of spans) {
      if (sp.type === "text") out += escHtml(sp.value).replace(/\n/g, "<br/>");
      else if (sp.type === "cite") out += "[" + escHtml(sp.label || sp.id || "") + "]";
      else if (sp.type === "code") out += "<code>" + escHtml(sp.value) + "</code>";
      else if (sp.type === "link") out += inlineHtml(sp.children);
      else { const tag = sp.type === "strong" ? "strong" : "em"; out += "<" + tag + ">" + inlineHtml(sp.children) + "</" + tag + ">"; }
    }
    return out;
  }
  function toHtml(text) {
    return parse(text).map((b) => {
      if (b.type === "heading") { const h = "h" + Math.min(4, b.level); return "<" + h + ">" + inlineHtml(b.inline) + "</" + h + ">"; }
      if (b.type === "code") return "<pre><code>" + escHtml(b.text) + "</code></pre>";
      if (b.type === "hr") return "<p>———</p>";
      if (b.type === "blockquote") return "<blockquote><p>" + inlineHtml(b.inline) + "</p></blockquote>";
      if (b.type === "list") { const tag = b.ordered ? "ol" : "ul"; return "<" + tag + ">" + b.items.map((it) => "<li>" + inlineHtml(it) + "</li>").join("") + "</" + tag + ">"; }
      return "<p>" + inlineHtml(b.inline) + "</p>";
    }).join("\n");
  }

  window.NodusMarkdown = { parse, parseInline, safeExternalUrl, render, toHtml, chartSvg, cleanSvg, figureSvg };
})();
