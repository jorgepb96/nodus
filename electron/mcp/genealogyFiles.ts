// Incoming files for the genealogy MCP write tools. An MCP client can hand Nodus a
// document three ways: a local path (clients that share this machine's filesystem),
// base64 bytes (chat clients without a filesystem; bounded by the MCP request size),
// or a public http(s) URL that Nodus downloads itself through the SSRF-guarded
// public downloader. Each way resolves to a file on disk that the ordinary archive
// ingestion reads, so OCR, de-duplication and text extraction behave exactly as for a
// file the user picks in the app.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fetchPublicResource, responseToTemporaryFile, safeRemoteFileName } from '../network/publicDownload';

/** Largest document accepted from a local path or a URL. */
export const MAX_MCP_FILE_BYTES = 64 * 1024 * 1024;

/** Document and image formats the archive can store and extract. Anything else is
 *  refused so a client cannot pull arbitrary local files (keys, configs) into a vault. */
const ACCEPTED_EXTENSIONS = new Set([
  '.pdf', '.epub', '.txt', '.md', '.markdown', '.csv', '.xlsx', '.docx', '.odt',
  '.png', '.jpg', '.jpeg', '.tif', '.tiff', '.webp', '.bmp',
]);

export const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.tif', '.tiff', '.webp', '.bmp']);

export function mimeForImageExtension(ext: string): string {
  const e = ext.toLowerCase();
  if (e === '.png') return 'image/png';
  if (e === '.webp') return 'image/webp';
  if (e === '.bmp') return 'image/bmp';
  if (e === '.tif' || e === '.tiff') return 'image/tiff';
  return 'image/jpeg';
}

export interface IncomingFileSpec {
  filePath?: string;
  fileBase64?: string;
  fileName?: string;
  fileUrl?: string;
}

export interface IncomingFile {
  /** Absolute path of the file to ingest. */
  path: string;
  /** For a downloaded file, the URL it finally came from (after redirects). */
  downloadedFrom: string | null;
  /** Removes any temporary copy. Safe to call more than once. */
  cleanup(): void;
}

export class IncomingFileError extends Error {}

function assertAcceptedExtension(fileName: string): void {
  const ext = path.extname(fileName).toLowerCase();
  if (!ACCEPTED_EXTENSIONS.has(ext)) {
    throw new IncomingFileError(
      `Unsupported file type "${ext || '(none)'}". Accepted: ${[...ACCEPTED_EXTENSIONS].join(', ')}.`
    );
  }
}

function temporaryCopy(fileName: string, bytes: Buffer): IncomingFile {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodus-mcp-file-'));
  const file = path.join(dir, fileName);
  fs.writeFileSync(file, bytes, { mode: 0o600 });
  return { path: file, downloadedFrom: null, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

/** How many of the three file inputs a call supplied. */
export function countFileInputs(spec: IncomingFileSpec): number {
  return [spec.filePath, spec.fileBase64, spec.fileUrl].filter((value) => typeof value === 'string' && value.trim()).length;
}

/** Resolve the one file input of a call to a readable file, or null when none was given. */
export async function resolveIncomingFile(spec: IncomingFileSpec): Promise<IncomingFile | null> {
  const count = countFileInputs(spec);
  if (count === 0) return null;
  if (count > 1) throw new IncomingFileError('Give only one of filePath, fileBase64 or fileUrl.');

  if (spec.filePath?.trim()) {
    const filePath = spec.filePath.trim();
    if (!path.isAbsolute(filePath)) throw new IncomingFileError('filePath must be an absolute path on this computer.');
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      throw new IncomingFileError(`No file exists at "${filePath}".`);
    }
    if (!stat.isFile()) throw new IncomingFileError(`"${filePath}" is not a regular file.`);
    if (stat.size === 0) throw new IncomingFileError('The file is empty.');
    if (stat.size > MAX_MCP_FILE_BYTES) throw new IncomingFileError('The file is larger than 64 MB.');
    assertAcceptedExtension(filePath);
    return { path: filePath, downloadedFrom: null, cleanup: () => undefined };
  }

  if (spec.fileBase64?.trim()) {
    const rawName = spec.fileName?.trim();
    if (!rawName) throw new IncomingFileError('fileName (with its extension, e.g. "acta.pdf") is required with fileBase64.');
    // Check the name the client gave before sanitising it: the sanitiser swaps an
    // unknown extension for a guessed one, which would quietly relabel the bytes.
    assertAcceptedExtension(rawName);
    const fileName = safeRemoteFileName(path.basename(rawName), undefined);
    const cleaned = spec.fileBase64.replace(/^data:[^;,]*;base64,/, '').replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) throw new IncomingFileError('fileBase64 is not valid base64.');
    const bytes = Buffer.from(cleaned, 'base64');
    if (!bytes.length) throw new IncomingFileError('fileBase64 decodes to an empty file.');
    return temporaryCopy(fileName, bytes);
  }

  const url = spec.fileUrl!.trim();
  let fetched;
  try {
    fetched = await fetchPublicResource(url, { maxBytes: MAX_MCP_FILE_BYTES, timeoutMs: 60_000 });
  } catch (error) {
    throw new IncomingFileError(`Could not download ${url}: ${error instanceof Error ? error.message : String(error)}`);
  }
  let temporary: { dir: string; file: string };
  try {
    temporary = await responseToTemporaryFile(
      fetched.response,
      { fileName: spec.fileName?.trim() || undefined, url: fetched.finalUrl },
      { prefix: 'nodus-mcp-download-', maxBytes: MAX_MCP_FILE_BYTES }
    );
  } catch (error) {
    throw new IncomingFileError(`Could not download ${url}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const cleanup = () => fs.rmSync(temporary.dir, { recursive: true, force: true });
  try {
    assertAcceptedExtension(temporary.file);
  } catch (error) {
    cleanup();
    throw new IncomingFileError(
      `${(error as Error).message} The URL served a web page or another format; to keep it as a link, pass it as \`url\` instead of \`fileUrl\`.`
    );
  }
  return { path: temporary.file, downloadedFrom: fetched.finalUrl, cleanup };
}
