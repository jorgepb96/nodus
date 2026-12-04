/* eslint-disable no-undef */
import { annotationSort, colorName, isImage } from "./annotation-data.sys.mjs";

const HTML = "http://www.w3.org/1999/xhtml";
const MM_TO_PT = 72 / 25.4;
const MARGIN_MM = 20;
const LOGO_URL = "chrome://nodus/content/runtime/nodus-logo.png";
const REPORT_URL = "chrome://nodus/content/annotation-report.html";
let reportNumber = 0;

function element(doc, tag, className = "", text) {
  const node = doc.createElementNS(HTML, tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

async function populateReport(doc, { entries, tr, language, reportStyle, scope, meanings, getImage }, signal) {
  const make = (tag, cls, text) => element(doc, tag, cls, text);
  const sorting = annotationSort(language);
  const documents = new Map();
  for (const row of [...entries].sort(sorting.referenceSort)) {
    if (!documents.has(row.reference.id)) documents.set(row.reference.id, { work: row.reference, rows: [] });
    documents.get(row.reference.id).rows.push(row);
  }
  doc.documentElement.lang = language;
  doc.title = "Nodus Research · " + tr("report");
  doc.head.append(make("style", "", reportStyle));
  const head = make("header", "report-head");
  const brand = make("p", "brand");
  const mark = make("img");
  mark.alt = "";
  mark.src = LOGO_URL;
  brand.append(mark, doc.createTextNode("Nodus Research"));
  head.append(brand, make("h1", "", tr("report")), make("p", "report-scope", scope),
    make("p", "report-count", tr(entries.length === 1 ? "reportCountOne" : "reportCount", { n: entries.length })));
  doc.body.append(head);

  const index = documents.size > 1 ? make("ol") : null;
  if (index) {
    const nav = make("nav", "contents");
    nav.append(make("h2", "", tr("contents")), index);
    doc.body.append(nav);
  }
  const main = make("main");
  doc.body.append(main);
  const images = [];
  for (const [i, { work, rows }] of [...documents.values()].entries()) {
    signal.throwIfAborted();
    const id = "reference-" + (i + 1);
    const title = work.title || tr("untitled");
    const reference = make("section", "reference");
    const intro = make("header", "reference-intro");
    const heading = make("h2", "", title);
    heading.id = id;
    intro.append(heading);
    reference.append(intro);
    if (index) {
      const item = make("li");
      const link = make("a", "", title);
      link.href = "#" + id;
      item.append(link);
      index.append(item);
    }
    const meta = make("dl", "bibliography");
    const fields = { author: work.authors.join(", "), year: work.year,
      contributors: work.contributors.join(", "), ...work.metadata };
    if (fields.year === fields.date) delete fields.date;
    for (const [key, value] of Object.entries(fields)) {
      if (!value) continue;
      const field = make("div", "bibliography-row");
      field.append(make("dt", "", tr(key)), make("dd", "", value));
      meta.append(field);
    }
    if (meta.childElementCount) intro.append(meta);
    const attachmentCount = new Set(rows.map(row => row.attachmentKey)).size;
    for (const row of rows.sort(sorting.pageSort)) {
      signal.throwIfAborted();
      const visual = isImage(row);
      const shortCopy = (row.text + row.comment).length <= 480 && (row.text + row.comment).split("\n").length <= 5;
      const item = make("article", shortCopy ? "annotation compact" : "annotation");
      if (row.color) item.style.setProperty("--annotation-color", row.color);
      const label = [row.page ? tr("page", { n: row.page }) : "", tr(row.type),
        row.color ? meanings[row.color] || colorName(row.color, tr) : "",
        attachmentCount > 1 || row.attachmentTitle !== work.title ? row.attachmentTitle : ""].filter(Boolean).join(" · ");
      const description = make("p", "annotation-meta", label);
      if (!visual) item.append(description);
      if (row.text) {
        item.append(make("p", "annotation-label", tr("original")), make("blockquote", "original", row.text));
      }
      if (visual) {
        const crop = make("div", "crop-block");
        crop.append(description);
        const src = await getImage(row, true);
        if (src) {
          const image = make("img", "annotation-crop");
          image.src = src;
          image.alt = tr("imageAlt");
          crop.append(image);
          images.push(image);
        } else {
          crop.append(make("p", "missing-crop", tr("imageUnavailable")));
        }
        item.append(crop);
      }
      if (row.comment) {
        const comment = make("div", "comment-box");
        comment.append(make("p", "annotation-label", tr("comment")), make("p", "comment", row.comment));
        item.append(comment);
      }
      reference.append(item);
    }
    main.append(reference);
  }
  await Promise.all([mark.decode(), ...images.map(image => image.decode().catch(() => {
    image.replaceWith(make("p", "missing-crop", tr("imageUnavailable")));
  }))]);
  await doc.fonts.ready;
}

function printSettings() {
  const settings = Cc["@mozilla.org/gfx/printsettings-service;1"].getService(Ci.nsIPrintSettingsService).createNewPrintSettings();
  const native = Ci.nsIPrintSettings;
  const margin = MARGIN_MM / 25.4;
  Object.assign(settings, {
    printerName: "Mozilla Save to PDF",
    paperWidth: 210, paperHeight: 297, paperSizeUnit: native.kPaperSizeMillimeters,
    orientation: native.kPortraitOrientation,
    unwriteableMarginTop: 0, unwriteableMarginBottom: 0, unwriteableMarginLeft: 0, unwriteableMarginRight: 0,
    marginTop: margin, marginBottom: margin, marginLeft: margin, marginRight: margin,
    edgeBottom: 10 / 25.4, scaling: 1, shrinkToFit: false, printInColor: true, printBGColors: true, printBGImages: true,
    headerStrLeft: "", headerStrCenter: "", headerStrRight: "",
    footerStrLeft: "", footerStrCenter: "&P", footerStrRight: "",
    printSilent: true, outputFormat: native.kOutputFormatPDF, outputDestination: native.kOutputDestinationFile,
  });
  return settings;
}

// Gecko exposes one rectangle per fragment of the root element in its paginated
// clone. Use each content box as the origin so preview centering and zoom don't
// enter the PDF coordinates. Quartz drops fragment links when printing.
function linkGeometry(doc) {
  const origins = [...doc.documentElement.getClientRects()];
  function locate(rect) {
    const page = origins.findIndex(origin => rect.top >= origin.top - 1 && rect.top < origin.bottom + 1);
    if (page < 0) throw new Error("Cannot locate an annotation index entry on a printed page");
    const origin = origins[page];
    const scale = 170 * MM_TO_PT / origin.width;
    return {
      page, x: MARGIN_MM * MM_TO_PT + (rect.left - origin.left) * scale,
      y: MARGIN_MM * MM_TO_PT + (rect.top - origin.top) * scale,
      width: rect.width * scale, height: rect.height * scale,
    };
  }
  return [...doc.querySelectorAll(".contents a")].map(link => {
    const target = doc.getElementById(link.getAttribute("href").slice(1));
    return { target: locate(target.getClientRects()[0]), links: [...link.getClientRects()].map(locate) };
  });
}

async function addIndexLinks(path, geometry) {
  const { PDFDocument, PDFArray, PDFName } = ChromeUtils.importESModule("chrome://nodus/content/runtime/annotation-pdf.mjs");
  const pdf = await PDFDocument.load(await IOUtils.read(path));
  const pages = pdf.getPages();
  // Some print backends produce their own link actions with the original chrome
  // document URI. Replace these actions with portable, in-document destinations.
  const indexPages = new Set(geometry.flatMap(entry => entry.links.map(rect => rect.page)));
  for (const pageNumber of indexPages) {
    const page = pages[pageNumber];
    const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    for (let i = (annots?.size() ?? 0) - 1; i >= 0; i--) {
      if (annots.lookup(i)?.get(PDFName.of("Subtype"))?.toString() === "/Link") annots.remove(i);
    }
  }
  for (const { target, links } of geometry) {
    const destination = pages[target.page];
    const dest = [destination.ref, PDFName.of("XYZ"), null, destination.getHeight() - target.y + 8, null];
    for (const rect of links) {
      const page = pages[rect.page];
      const top = page.getHeight() - rect.y;
      const annotation = pdf.context.obj({
        Type: "Annot", Subtype: "Link", Rect: [rect.x, top - rect.height, rect.x + rect.width, top],
        Border: [0, 0, 0], Dest: dest,
      });
      page.node.addAnnot(pdf.context.register(annotation));
    }
  }
  await IOUtils.write(path, await pdf.save());
}

async function savePdf(win, preview, tr, signal) {
  const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
  const picker = new FilePicker();
  picker.init(win, tr("download"), picker.modeSave);
  picker.defaultString = tr("filename");
  picker.defaultExtension = "pdf";
  picker.appendFilter("PDF", "*.pdf");
  const result = await picker.show();
  if (result !== picker.returnOK && result !== picker.returnReplace) return false;
  signal.throwIfAborted();
  const geometry = linkGeometry(preview.contentDocument);
  const path = picker.file;
  const dir = await IOUtils.createUniqueDirectory(PathUtils.parent(path), ".nodus-annotations");
  const staging = PathUtils.join(dir, "report.pdf");
  try {
    const settings = printSettings();
    settings.toFileName = staging;
    // Print the already paginated clone the user is looking at.
    await preview.browsingContext.print(settings);
    signal.throwIfAborted();
    if (geometry.length) await addIndexLinks(staging, geometry);
    signal.throwIfAborted();
    await IOUtils.move(staging, path, { noOverwrite: result !== picker.returnReplace });
    return true;
  } finally {
    await IOUtils.remove(dir, { recursive: true }).catch(error => win.console.error(error));
  }
}

export function previewAnnotationReport(win, input) {
  const { tr, language, Zotero } = input;
  const doc = win.document;
  const make = (tag, cls, text) => element(doc, tag, cls, text);
  const modal = make("dialog", "nd-ann nd-ann-preview");
  modal.lang = language;
  modal.setAttribute("aria-label", tr("preview"));
  const head = make("header", "nd-ann-head");
  const status = make("p", "nd-ann-status", tr("preparing"));
  status.setAttribute("role", "status");
  const abort = new win.AbortController();
  const { signal } = abort;
  let resolveDone, rejectDone;
  const done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject; });
  let saved = false;
  const close = () => {
    abort.abort();
    if (modal.open) modal.close();
    modal.remove();
    resolveDone(saved);
  };
  const button = (label, cls, handler) => {
    const node = make("button", cls, tr(label));
    node.type = "button";
    node.addEventListener("click", handler);
    return node;
  };
  const source = doc.createXULElement("browser");
  source.setAttribute("type", "content");
  const preview = doc.createXULElement("browser");
  source.style.cssText = "position:absolute;visibility:hidden;width:1px;height:1px;pointer-events:none";
  source.setAttribute("aria-hidden", "true");
  preview.classList.add("nd-ann-preview-frame");
  preview.setAttribute("printpreview", "true");
  preview.setAttribute("nodefaultsrc", "true");
  preview.setAttribute("aria-label", tr("preview"));
  preview.addEventListener("DOMWindowClose", event => {
    // Gecko can close its print browser when a job finishes. Keep the event
    // inside the preview so it cannot close Zotero's library window.
    event.stopPropagation();
    event.preventDefault();
  });
  const closeButton = button("close", "", close);
  const download = button("download", "nd-ann-primary", async () => {
    closeButton.disabled = download.disabled = true;
    status.textContent = tr("saving");
    try {
      if (!await savePdf(win, preview, tr, signal)) {
        status.textContent = "";
        return;
      }
      saved = true;
      close();
    } catch (error) {
      if (signal.aborted) return;
      Zotero.logError(error);
      status.textContent = tr("saveError");
    } finally {
      closeButton.disabled = download.disabled = false;
    }
  });
  download.disabled = true;
  head.append(make("h2", "", tr("preview")));
  const footer = make("footer", "nd-ann-footer");
  footer.append(status, closeButton, download);
  modal.append(head, source, footer);
  modal.addEventListener("cancel", event => { if (closeButton.disabled) event.preventDefault(); });
  modal.addEventListener("close", close, { once: true });
  doc.documentElement.append(modal);
  preview.setAttribute("type", "content");
  preview.setAttribute("initialBrowsingContextGroupId", source.browsingContext.group.id);
  modal.insertBefore(preview, footer);
  modal.showModal();
  closeButton.focus();

  Promise.resolve().then(async () => {
    const url = REPORT_URL + "?report=" + ++reportNumber;
    source.loadURI(Services.io.newURI(url), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    const until = Date.now() + 10000;
    let report;
    while (true) {
      signal.throwIfAborted();
      report = source.contentDocument;
      if (report?.documentURI === url && report.readyState === "complete") break;
      if (Date.now() >= until) throw new Error("Could not load the annotation report template (" + report?.documentURI + ")");
      await new Promise(resolve => win.setTimeout(resolve, 30));
    }
    await populateReport(report, input, signal);
    signal.throwIfAborted();
    await preview.frameLoader.printPreview(printSettings(), source.browsingContext);
    if (signal.aborted) return;
    status.textContent = "";
    download.disabled = false;
  }).catch(error => {
    if (signal.aborted) return;
    rejectDone(error);
    close();
  });
  return { close, done };
}
