// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Entry of the Notepad bundle (content/runtime/notepad/main.js). The page
 * (notepad.html) sets up Zotero, the Notepad service and the plugin version
 * first; ?layout= chooses the sidebar section, the window or the picker.
 */
import '@blocknote/ariakit/style.css';
import 'katex/dist/katex.min.css';
import './notepad.css';
import { createRoot } from 'react-dom/client';
import { SidebarApp, WindowApp } from './App';
import { Picker } from './Picker';
import { ErrorBoundary, MenuHost, ToastHost } from './ui';
import { hasHost } from './host';
import { activeLang, tr } from './strings';
import { installSetImmediate } from './immediate';

installSetImmediate();

// Errors outside React's render (timers, promises) do not unmount the app, but
// they must reach Zotero's error log all the same.
for (const [event, read] of [['error', (e: ErrorEvent) => e.error || e.message], ['unhandledrejection', (e: PromiseRejectionEvent) => e.reason]] as const) {
  window.addEventListener(event, (e: Event) => { try { (globalThis as any).Zotero?.logError?.(read(e as never)); } catch (x) { /* no logger */ } });
}

function mount() {
  const root = document.getElementById('zs-root')!;
  const layout = new URLSearchParams(location.search).get('layout') || 'sidebar';
  document.documentElement.lang = activeLang();
  document.documentElement.dataset.layout = layout;
  if (!hasHost()) { root.textContent = 'Notepad could not reach Zotero.'; return; }
  const app = layout === 'window' ? <WindowApp /> : layout === 'picker' ? <Picker /> : <SidebarApp />;
  createRoot(root).render(<ErrorBoundary fallback={(error) => <div className="zs-doc zs-doc--failed" role="alert">
    <p>{tr('editor.failed')}</p>
    <code>{String(error?.message || error)}</code>
    <button type="button" className="zs-btn zs-btn--primary" onClick={() => location.reload()}>{tr('act.retry')}</button>
  </div>}>
    <ToastHost><MenuHost>{app}</MenuHost></ToastHost>
  </ErrorBoundary>);
}

mount();
