import { peopleToAimFor } from '../core/milestones';

/** Tells when the city passes a number of people to aim for: once in a visit, however often it falls below it again. */
export class PeopleNews {
  /** The most people it has had. */
  private most: number;

  /** `population`: of the city as it is opened, of which nothing is news. */
  constructor(population: number, private readonly largeMap: boolean) {
    this.most = population;
  }

  /** The number that it has just reached, or null. */
  next(population: number): number | null {
    const reached = peopleToAimFor(this.largeMap).findLast((people) => people > this.most && people <= population);
    this.most = Math.max(this.most, population);
    return reached ?? null;
  }
}
