import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

type Point = { x: number; y: number };

/** The key that zooms with the wheel. Ctrl also works on a Mac, as in any browser. */
export const ZOOM_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? '⌘' : 'Ctrl';

/** How much one wheel event zooms. A pinch sends many small deltas and a mouse notch a large
 *  one, so the delta is capped: a notch is a step of about a quarter. */
export function wheelZoomFactor(event: Pick<WheelEvent, 'deltaY' | 'deltaMode'>): number {
  const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
  return Math.exp(-Math.max(-24, Math.min(24, pixels)) * 0.01);
}

/**
 * Zoom for a scrolling viewport whose first child is drawn at `zoom`. Pinching on the trackpad
 * (which Chromium reports as a wheel with Ctrl) and Ctrl or ⌘ + wheel zoom around the pointer;
 * `zoomTo` without a point zooms around the centre. `mounted` says whether the viewport is there.
 */
export function useScrollZoom(viewportRef: RefObject<HTMLElement | null>, { min, max, mounted }: { min: number; max: number; mounted: boolean }) {
  const [zoom, setZoom] = useState(1);
  const drawn = useRef(1);
  const target = useRef(1);
  const anchor = useRef<{ at: Point; offset: Point } | null>(null);

  const zoomTo = useCallback((next: number, at?: Point) => {
    const value = Math.max(min, Math.min(max, next));
    const view = viewportRef.current;
    const content = view?.firstElementChild;
    if (value === target.current) return;
    if (view && content) {
      const box = view.getBoundingClientRect();
      const point = at ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      // Measured from the middle of the content, which stays put whether or not it fills the viewport.
      const rect = content.getBoundingClientRect();
      anchor.current = {
        at: point,
        offset: { x: (point.x - rect.left - rect.width / 2) / drawn.current, y: (point.y - rect.top - rect.height / 2) / drawn.current },
      };
    }
    target.current = value;
    setZoom(value);
  }, [max, min, viewportRef]);

  useLayoutEffect(() => {
    drawn.current = zoom;
    const view = viewportRef.current;
    const content = view?.firstElementChild;
    const held = anchor.current;
    anchor.current = null;
    if (!view || !content || !held) return;
    const rect = content.getBoundingClientRect();
    view.scrollLeft += rect.left + rect.width / 2 + held.offset.x * zoom - held.at.x;
    view.scrollTop += rect.top + rect.height / 2 + held.offset.y * zoom - held.at.y;
  }, [viewportRef, zoom]);

  useEffect(() => {
    const view = viewportRef.current;
    if (!mounted || !view) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomTo(target.current * wheelZoomFactor(event), { x: event.clientX, y: event.clientY });
    };
    view.addEventListener('wheel', wheel, { passive: false });
    return () => view.removeEventListener('wheel', wheel);
  }, [mounted, viewportRef, zoomTo]);

  return { zoom, zoomTo };
}
