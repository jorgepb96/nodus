// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Images in Zotero notes are embedded-image attachments referenced by key;
 * images of advanced documents are files in Notepad's asset folder. Both are
 * shown through object URLs made once per file.
 */
import { service, Z } from './host';

const cache = new Map<string, Promise<string>>();
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

async function fileUrl(path: string, mime: string): Promise<string> {
  const bytes = await (globalThis as any).IOUtils.read(path);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}
export function attachmentImageUrl(libraryID: number, key: string): Promise<string> {
  const id = `${libraryID}/${key}`;
  if (!cache.has(id)) cache.set(id, (async () => {
    const item = Z().Items.getByLibraryAndKey(libraryID, key);
    if (!item) return '';
    const path = await item.getFilePathAsync();
    if (!path) return '';
    return fileUrl(path, item.attachmentContentType || 'image/png');
  })().catch(() => ''));
  return cache.get(id)!;
}
export function assetUrl(name: string): Promise<string> {
  if (!cache.has(name)) cache.set(name, (async () => {
    const path = service().assetPath(name);
    if (!path) return '';
    return fileUrl(path, MIME[name.split('.').pop() ?? ''] ?? 'image/png');
  })().catch(() => ''));
  return cache.get(name)!;
}
/** BlockNote's image block asks for a display URL for a stored one. */
export async function resolveImageUrl(url: string): Promise<string> {
  const asset = /^nodus-notepad-asset:([a-f0-9]{64}\.[a-z0-9]{1,5})$/.exec(url);
  if (asset) return assetUrl(asset[1]);
  const embedded = /^nodus-zotero-image:(\d+)\/([A-Z0-9]{8})$/.exec(url);
  if (embedded) return attachmentImageUrl(Number(embedded[1]), embedded[2]);
  return url;
}
export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
}
export async function dataUrlBytes(url: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const response = await fetch(url);
  const blob = await response.blob();
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type || 'image/png' };
}
