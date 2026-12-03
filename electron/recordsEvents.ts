// Tells open windows that the records layer (persons, kinship, events, archive) was
// changed outside the renderer — today by the MCP write tools — so the Personas view
// and the family tree reload instead of showing a stale tree until the next visit.
// Bursts (an agent adding a whole family in a few seconds) collapse into one reload.

import { BrowserWindow } from 'electron';

const DEBOUNCE_MS = 400;
let pending: ReturnType<typeof setTimeout> | null = null;

export function notifyRecordsChanged(): void {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('records:changed');
    }
  }, DEBOUNCE_MS);
  pending.unref?.();
}
