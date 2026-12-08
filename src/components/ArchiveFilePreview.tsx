import { useEffect, useRef, useState } from 'react';
import type { ArchiveItem, ArchiveItemKind } from '@shared/types';
import { Icon } from './ui';
import { toast } from './feedback';
import { archiveItemUrl } from '../lib/archiveFileUrl';
import { useScrollZoom, ZOOM_KEY } from '../hooks/useScrollZoom';
import { t, tx } from '../i18n';

export const ARCHIVE_KIND_ICON: Record<ArchiveItemKind, string> = {
  image: 'image',
  csv: 'table',
  xlsx: 'table',
  pdf: 'fileText',
  text: 'notebook',
  other: 'file',
};

export type ArchivePreviewMode = 'image' | 'pdf' | 'audio' | 'video' | 'text' | 'none';

/** How an item can be shown inside Nodus. Chromium has no TIFF decoder, so a TIFF scan falls
 *  back to its extracted text or to its own application. */
export function archivePreviewMode(item: ArchiveItem): ArchivePreviewMode {
  const name = item.fileName?.toLowerCase() ?? '';
  if (item.hasBlob) {
    if (item.kind === 'pdf') return 'pdf';
    if (item.kind === 'image' && !/\.tiff?$/.test(name) && !item.mimeType?.includes('tiff')) return 'image';
    if (/\.(mp3|wav|m4a|ogg|flac)$/.test(name)) return 'audio';
    if (/\.(mp4|mov|webm)$/.test(name)) return 'video';
  }
  return item.extractedText?.trim() ? 'text' : 'none';
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** `PDF · partida.pdf · 320 KB`, or that the entry has no file. */
export function archiveFileSummary(item: ArchiveItem): string {
  if (!item.hasBlob) return t('Sin archivo adjunto');
  return [item.fileName || item.kind.toUpperCase(), item.bytes ? formatFileSize(item.bytes) : null].filter(Boolean).join(' · ');
}

export async function openArchiveFile(itemId: string): Promise<void> {
  try {
    await window.nodus.openArchiveItemFile(itemId);
  } catch (cause) {
    toast(cause instanceof Error ? cause.message : String(cause), { tone: 'error' });
  }
}

export async function saveArchiveFile(itemId: string): Promise<void> {
  try {
    if (await window.nodus.saveArchiveItemFile(itemId)) toast(t('Copia guardada.'), { tone: 'success' });
  } catch (cause) {
    toast(cause instanceof Error ? cause.message : String(cause), { tone: 'error' });
  }
}

const ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6, 8];

/** A picture or a text that can be enlarged: pinch, Ctrl or ⌘ + wheel, or the buttons. */
function ZoomablePreview({ item, url, mode, onFailed }: { item: ArchiveItem; url: string; mode: 'image' | 'text'; onFailed: () => void }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const max = mode === 'image' ? 8 : 3;
  const { zoom, zoomTo } = useScrollZoom(viewportRef, { min: 1, max, mounted: true });

  // The frame, not the viewport: the viewport loses width to its own scrollbar as it zooms.
  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setFrame({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const padding = 32;
  const fit = natural.width && frame.width
    ? Math.min(1, (frame.width - padding) / natural.width, (frame.height - padding) / natural.height)
    : 0;

  return (
    <div ref={frameRef} className="relative h-full" data-testid={`archive-preview-${mode}`}>
      <div ref={viewportRef} className="flex h-full overflow-auto p-4">
        {mode === 'image' ? (
          <img
            src={url}
            alt={item.title}
            draggable={false}
            className={`m-auto block max-w-none shrink-0 ${zoom === 1 ? 'cursor-zoom-in' : 'cursor-zoom-out'}`}
            style={fit ? { width: natural.width * fit * zoom, height: natural.height * fit * zoom } : { visibility: 'hidden' }}
            onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth || 1000, height: event.currentTarget.naturalHeight || 1000 })}
            onError={onFailed}
            onClick={(event) => zoomTo(zoom === 1 ? 2 : 1, { x: event.clientX, y: event.clientY })}
          />
        ) : (
          <pre
            className="mx-auto h-fit w-full max-w-3xl shrink-0 whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-white p-6 font-sans text-sm leading-6 text-neutral-800 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200"
            style={{ zoom }}
          >
            {item.extractedText}
          </pre>
        )}
      </div>
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center rounded-lg border border-neutral-200 bg-white/95 p-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900/95">
        <button className="btn btn-ghost h-7 w-7 p-0" aria-label={t('Alejar')} title={t('Alejar')} disabled={zoom <= 1} onClick={() => zoomTo([...ZOOM_STEPS].reverse().find((step) => step < zoom - 0.01) ?? 1)}>
          <Icon name="minus" size={14} />
        </button>
        <span
          className="w-12 text-center text-xs tabular-nums text-neutral-600 dark:text-neutral-300"
          data-testid="archive-preview-zoom"
          title={tx('Pellizca en el trackpad o usa {key} + rueda para ampliar o alejar', { key: ZOOM_KEY })}
        >
          {Math.round(zoom * 100)}%
        </span>
        <button className="btn btn-ghost h-7 w-7 p-0" aria-label={t('Acercar')} title={t('Acercar')} disabled={zoom >= max} onClick={() => zoomTo(ZOOM_STEPS.find((step) => step > zoom + 0.01) ?? max)}>
          <Icon name="plus" size={14} />
        </button>
      </div>
    </div>
  );
}

/** The document itself. Bytes are streamed by the nodus-archive protocol, never copied over IPC. */
export function ArchiveFilePreview({ item }: { item: ArchiveItem }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [item.itemId, item.contentHash]);

  const mode = failed ? 'none' : archivePreviewMode(item);
  const url = archiveItemUrl(item);

  if (mode === 'pdf') {
    return <iframe data-testid="archive-preview-pdf" className="h-full w-full border-0 bg-white" src={`${url}#navpanes=0&view=FitH`} title={item.title} />;
  }
  if (mode === 'image' || mode === 'text') {
    return <ZoomablePreview key={`${item.itemId}:${item.contentHash}:${mode}`} item={item} url={url} mode={mode} onFailed={() => setFailed(true)} />;
  }
  if (mode === 'audio') {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <audio className="w-full max-w-lg" controls preload="metadata" src={url} aria-label={item.title} onError={() => setFailed(true)} />
      </div>
    );
  }
  if (mode === 'video') {
    return (
      <div className="flex h-full items-center justify-center bg-black p-4">
        <video className="max-h-full max-w-full" controls preload="metadata" src={url} aria-label={item.title} onError={() => setFailed(true)} />
      </div>
    );
  }
  return (
    <div className="flex h-full items-center justify-center p-8 text-center" data-testid="archive-preview-none">
      <div className="max-w-xs">
        <Icon name={ARCHIVE_KIND_ICON[item.kind]} size={34} className="mx-auto text-neutral-400 dark:text-neutral-600" />
        <p className="mt-3 text-sm text-neutral-500">
          {item.hasBlob
            ? t('Este formato no tiene vista previa. Ábrelo con su aplicación o descarga una copia.')
            : t('Esta entrada no tiene archivo adjunto.')}
        </p>
      </div>
    </div>
  );
}
