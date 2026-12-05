// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * setImmediate for the Notepad pages. JSZip (inside the Word exporter) installs the
 * `setimmediate` polyfill when the page has none; the polyfill posts a message to
 * the window and runs the task only when `event.source === window`, which is never
 * true in a Zotero chrome window, so the Word export waited forever. A
 * MessageChannel port has no such check. Must run before the Word chunk loads.
 */
type Task = { fn: (...args: unknown[]) => void; args: unknown[] };

export function installSetImmediate(target: Record<string, unknown> = globalThis as unknown as Record<string, unknown>): void {
  if (typeof target.setImmediate === 'function') return;
  const tasks = new Map<number, Task>();
  let next = 1;
  let post: (handle: number) => void;
  try {
    const channel = new MessageChannel();
    channel.port1.onmessage = event => run(event.data as number);
    post = handle => channel.port2.postMessage(handle);
  } catch {
    post = handle => { setTimeout(() => run(handle), 0); };
  }
  function run(handle: number) {
    const task = tasks.get(handle);
    if (!task) return;
    tasks.delete(handle);
    task.fn(...task.args);
  }
  target.setImmediate = (fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    const handle = next++;
    tasks.set(handle, { fn, args });
    post(handle);
    return handle;
  };
  target.clearImmediate = (handle: number) => { tasks.delete(handle); };
}
