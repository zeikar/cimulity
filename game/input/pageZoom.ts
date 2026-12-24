/**
 * The home screen can be zoomed like any page, and its zoom is still there in the city. In the city a pinch zooms the map,
 * so until the page is back at its own size the pinches must go to the browser, or nothing could undo it.
 */

export function isPageZoomed(): boolean {
  return (window.visualViewport?.scale ?? 1) > 1.01;
}

/** Returns what ends the watch. */
export function watchPageZoom(onChange: () => void): () => void {
  const viewport = window.visualViewport;
  viewport?.addEventListener('resize', onChange);
  return () => viewport?.removeEventListener('resize', onChange);
}
