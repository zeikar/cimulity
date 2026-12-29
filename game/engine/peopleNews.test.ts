import { describe, expect, it } from 'vitest';
import { PeopleNews } from './peopleNews';

/** What a city that is opened with the first of these populations tells of the others. */
const told = ([opened, ...then]: number[], mapTiles = 64 * 64) => {
  const news = new PeopleNews(opened, mapTiles);
  return then.map((population) => news.next(population));
};

describe('PeopleNews', () => {
  it('tells each number of people once', () => {
    expect(told([15_960, 15_999, 16_000, 16_012, 23_990, 24_003, 31_000, 32_000, 41_000, 60_000])).toEqual([null, 16_000, null, null, 24_000, null, 32_000, 40_000, null]);
  });

  it('says nothing more of a number while the city swings about it', () => {
    expect(told([15_900, 16_010, 15_980, 16_020, 15_000, 16_500])).toEqual([16_000, null, null, null, null]);
  });

  it('says nothing of what a city has when it is opened, also after it has lost it', () => {
    expect(told([17_000, 17_001, 15_000, 17_000, 24_000])).toEqual([null, null, null, 24_000]);
    expect(told([16_000, 16_001])).toEqual([null]);
  });

  it('goes on to 75,000 on a large map only', () => {
    expect(told([39_000, 40_000, 60_000, 75_000, 90_000], 96 * 96)).toEqual([40_000, 60_000, 75_000, null]);
    expect(told([39_000, 40_000, 60_000, 75_000])).toEqual([40_000, null, null]);
  });
});
