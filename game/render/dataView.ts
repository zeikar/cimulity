/**
 * Shared display-only data-view selector. RENDER-ONLY; no core/save coupling.
 */

export type DataView = 'none' | 'traffic' | 'jobs' | 'utilities' | 'services' | 'land' | 'subway';

/** Their colours lie on roads and land, or their lines below the ground, which buildings would hide: every building is drawn as a low block, also if the player did not ask for that. */
export const LOW_VIEWS: ReadonlySet<DataView> = new Set<DataView>(['traffic', 'land', 'subway']);
