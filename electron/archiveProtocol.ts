import { protocol } from 'electron';
import {
  getArchiveFileBlobSlice,
  getArchiveFilePayloadInfo,
} from './db/archiveFilesRepo';
import { getItemBlobSlice, getItemPayloadInfo } from './db/archiveRepo';

export const NODUS_ARCHIVE_SCHEME = 'nodus-archive';

export function registerArchiveSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: NODUS_ARCHIVE_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
      },
    },
  ]);
}

export interface ByteRange {
  start: number;
  end: number;
}

/** Parse one RFC 7233 byte range. Multipart ranges are intentionally unsupported. */
export function parseArchiveByteRange(value: string | null, size: number): ByteRange | null | 'invalid' {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || size < 0) return 'invalid';
  const rawStart = match[1];
  const rawEnd = match[2];
  if (!rawStart && !rawEnd) return 'invalid';
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'invalid';
    return { start: Math.max(0, size - suffix), end: Math.max(0, size - 1) };
  }
  const start = Number(rawStart);
  const requestedEnd = rawEnd ? Number(rawEnd) : size - 1;
  if (
    !Number.isSafeInteger(start)
    || !Number.isSafeInteger(requestedEnd)
    || start < 0
    || requestedEnd < start
    || start >= size
  ) return 'invalid';
  return { start, end: Math.min(requestedEnd, size - 1) };
}

interface ArchivePayload {
  fileName: string | null;
  mimeType: string;
  byteSize: number;
  contentHash: string | null;
  read(start: number, endExclusive: number): Buffer | null;
}

/**
 * `nodus-archive://file/<id>` is a preserved file of the primary-sources archive;
 * `nodus-archive://item/<id>` is the attachment stored on the archive item itself, which is
 * where the genealogy archive keeps its documents.
 */
function payloadFromRequest(request: Request): ArchivePayload | null | 'invalid' {
  let host: string;
  let id: string;
  try {
    const url = new URL(request.url);
    host = url.hostname;
    const path = url.pathname.replace(/^\/+/, '');
    // An item URL may end in its file name, only for display.
    id = decodeURIComponent(host === 'item' ? path.split('/')[0] : path);
  } catch {
    return 'invalid';
  }
  if ((host !== 'file' && host !== 'item') || !id || id.length > 512) return 'invalid';
  if (host === 'item') {
    const info = getItemPayloadInfo(id);
    return info && { ...info, read: (start, end) => getItemBlobSlice(id, start, end) };
  }
  const info = getArchiveFilePayloadInfo(id);
  return info?.hasContent ? { ...info, read: (start, end) => getArchiveFileBlobSlice(id, start, end) } : null;
}

function responseHeaders(info: ArchivePayload): Headers {
  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Content-Type': info.mimeType,
    'Cache-Control': info.contentHash
      ? 'private, max-age=31536000, immutable'
      : 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (info.fileName) {
    headers.set(
      'Content-Disposition',
      `inline; filename*=UTF-8''${encodeURIComponent(info.fileName.replace(/[\r\n]/g, ''))}`
    );
  }
  return headers;
}

/**
 * Database-backed, range-aware access to preserved objects.
 *
 * SQLite's substr(BLOB) reads only the requested slice, so Chromium's PDF/media
 * range requests never cross the IPC bridge and do not duplicate the whole object
 * in renderer memory.
 */
export function registerArchiveProtocol(): void {
  protocol.handle(NODUS_ARCHIVE_SCHEME, (request) => {
    try {
      const info = payloadFromRequest(request);
      if (info === 'invalid') return new Response(null, { status: 400 });
      if (!info) return new Response(null, { status: 404 });
      const headers = responseHeaders(info);
      const parsed = parseArchiveByteRange(request.headers.get('range'), info.byteSize);
      if (parsed === 'invalid') {
        headers.set('Content-Range', `bytes */${info.byteSize}`);
        return new Response(null, { status: 416, headers });
      }
      if (request.method === 'HEAD') {
        headers.set('Content-Length', String(parsed ? parsed.end - parsed.start + 1 : info.byteSize));
        if (parsed) headers.set('Content-Range', `bytes ${parsed.start}-${parsed.end}/${info.byteSize}`);
        return new Response(null, { status: parsed ? 206 : 200, headers });
      }
      const start = parsed?.start ?? 0;
      const end = parsed?.end ?? Math.max(0, info.byteSize - 1);
      const payload = info.read(start, end + 1);
      if (!payload) return new Response(null, { status: 404 });
      headers.set('Content-Length', String(payload.byteLength));
      if (parsed) headers.set('Content-Range', `bytes ${start}-${end}/${info.byteSize}`);
      return new Response(Uint8Array.from(payload), {
        status: parsed ? 206 : 200,
        headers,
      });
    } catch {
      // Vault switches can race an in-flight media request; fail the resource only.
      return new Response(null, { status: 503 });
    }
  });
}
