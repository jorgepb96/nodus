// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Smart Citations: the document analysis off the main thread, so a long book never
// stalls scrolling, selection or annotation in the reader.
import { analyzeDocument } from "./citations-doc.sys.mjs";

self.onmessage = (event) => {
  const { id, pages, detect } = event.data || {};
  try {
    const result = analyzeDocument(typeof pages === "string" ? JSON.parse(pages) : pages, { detect });
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: String(error && error.stack || error) });
  }
};
