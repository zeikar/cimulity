/** The one light of the evening, for trees and what moves. Pure. */

import { daylightAt, times } from './daylight';

export const EVENING = daylightAt(21);
export const GROUND_LIGHT = EVENING.ground;

export const duskOnGround = (color: number): number => times(color, GROUND_LIGHT);
