// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/** KaTeX (MIT) is loaded only when a document shows a formula. */
import { useEffect, useState } from 'react';

export type Katex = typeof import('katex').default;
let loaded: Katex | null = null;
let loading: Promise<Katex> | null = null;
const waiting = new Set<() => void>();

export function loadKatex(): Promise<Katex> {
  if (loaded) return Promise.resolve(loaded);
  loading ??= import('katex').then(module => {
    loaded = module.default;
    for (const wake of [...waiting]) wake();
    return loaded;
  });
  return loading;
}
export function useKatex(): Katex | null {
  const [katex, setKatex] = useState<Katex | null>(loaded);
  useEffect(() => {
    if (loaded) { setKatex(loaded); return; }
    const wake = () => setKatex(loaded);
    waiting.add(wake);
    void loadKatex();
    return () => { waiting.delete(wake); };
  }, []);
  return katex;
}
function escape(text: string) { return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
export function katexHtml(katex: Katex | null, formula: string, display: boolean): string {
  if (!katex) return `<code>${escape(formula)}</code>`;
  try { return katex.renderToString(formula, { displayMode: display, throwOnError: false, output: 'htmlAndMathml', trust: false, strict: 'ignore' }); }
  catch { return `<code>${escape(formula)}</code>`; }
}
