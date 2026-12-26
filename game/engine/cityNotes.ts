import type { SoundName } from '../audio/sounds';
import { isShort } from '../core/powerPlants';
import { FUNDING_FULL_PER_MILLE } from '../core/serviceFunding';
import type { TickUpdate } from './GameSession';

type CityState = Pick<TickUpdate, 'blackout' | 'power' | 'serviceFundingPerMille' | 'milestone' | 'unserved'>;

/** The red notice of the goal card, by its order. A mere forecast of an unpaid month is none: it can come and go with every purchase. */
function noticeOf({ blackout, power, serviceFundingPerMille }: CityState): 'blackout' | 'unpaid' | 'shortage' | null {
  if (blackout !== null) return 'blackout';
  if (serviceFundingPerMille < FUNDING_FULL_PER_MILLE) return 'unpaid';
  return isShort(power) ? 'shortage' : null;
}

/** Tells when the city itself makes a sound: for its very first building, and once for each red notice that appears. */
export class CityNotes {
  private built: boolean;
  private notice: ReturnType<typeof noticeOf>;

  /** `state`: of the city as it is opened, of which nothing is news. */
  constructor(state: CityState) {
    // A city that got further had its first building long ago, also with all of them bulldozed.
    this.built = state.unserved.total > 0 || state.milestone > 0;
    this.notice = noticeOf(state);
  }

  /** What to play now that the city is in `state`. Call it only when that can be heard: it tells each thing once. */
  next(state: CityState): SoundName | null {
    const notice = noticeOf(state), first = !this.built && state.unserved.total > 0;
    const isNews = notice !== null && notice !== this.notice;
    this.notice = notice;
    this.built ||= first;
    if (isNews) return 'warning';
    return first ? 'firstBuilding' : null;
  }
}
