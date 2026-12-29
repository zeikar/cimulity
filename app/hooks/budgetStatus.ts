// budgetStatus: display-only derived arithmetic over the population and the five
// budget scalars (money, monthlyIncome, monthlyFees, monthlyUpkeep, serviceFundingPerMille) that
// World already tracks. Lives beside laborStatus.ts — no game/core imports, no
// React, no side effects.

// Mirrors game/core/serviceFunding.FUNDING_FULL_PER_MILLE. Duplicated (not
// imported) so this file stays free of game/core imports; keep in sync by hand.
const FUNDING_FULL_PER_MILLE = 1000;

// A deficit whose runway is further out than this is not worth an alarm: a single road in an
// empty city already projects decades of runway, and a permanent red line trains the player
// to ignore it.
const RUNWAY_WARNING_MONTHS = 12;

export type BudgetInput = {
  population: number;
  money: number;
  monthlyIncome: number;
  monthlyFees: number;
  monthlyUpkeep: number;
  serviceFundingPerMille: number;
  /** There is a higher tax rate to choose. */
  taxCanRise: boolean;
  /** Names what the city wants more of; null when nothing is, or not even one tile can be paid. */
  zone: string | null;
  /** Names what can be bulldozed to save upkeep. */
  spare: string;
  /** Whether `spare` names plants. */
  plantToSpare: boolean;
  /** Says what a month that goes unpaid brings; null where it brings nothing. */
  help: string | null;
};

export type BudgetStatus = {
  netFlow: number;
  fundedPercent: number;
  underfunded: boolean;
  runwayMonths: number | null;
  warning: string | null;
};

const sentence = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}.`;

export function budgetStatus(input: BudgetInput): BudgetStatus {
  const { population, money, monthlyIncome, monthlyFees, monthlyUpkeep, serviceFundingPerMille, taxCanRise, zone, spare, plantToSpare, help } = input;
  const netFlow = monthlyIncome + monthlyFees - monthlyUpkeep;
  // WHY "funded N%", not a service level: this is the share of last month's
  // upkeep bill actually PAID (see fundingPerMille in game/core/serviceFunding.ts),
  // not a measure of how well any particular service is covered.
  const fundedPercent = Math.floor(serviceFundingPerMille / 10);
  const underfunded = serviceFundingPerMille < FUNDING_FULL_PER_MILLE;
  // Ceil, so any money left reads at least one month; 0 only once the treasury is already empty.
  const runwayMonths = netFlow < 0 ? Math.ceil(money / -netFlow) : null;

  const months = `${runwayMonths} ${runwayMonths === 1 ? 'month' : 'months'}`;
  const runsOut = runwayMonths !== null && runwayMonths <= RUNWAY_WARNING_MONTHS;
  // The settlement adds income, then pays min(upkeep, money): it comes up short whenever the
  // treasury can't absorb one month's deficit, not only once it is already empty.
  const nextUnpaid = netFlow < 0 && money < -netFlow;

  const earn = taxCanRise ? 'raise the tax' : zone && `zone ${zone}`;
  let warning: string | null = null;
  if (population === 0) {
    // It gives no advice: the line below it on the card names what the first home waits for. Nor does it say that growth
    // stops, because new homes appear in an unpaid month too.
    if (underfunded || nextUnpaid) warning = 'Nobody lives here to pay tax, so the upkeep goes unpaid.';
    else if (runsOut) warning = `Nobody lives here to pay tax: the money runs out in about ${months}.`;
  } else if (underfunded) {
    // WHY underfunded wins over the runway forecast: underfunded is a LIVE consequence
    // (growth is frozen right now, as of the last settlement), while runwayMonths is a
    // projection of what might happen later. A live consequence always outranks a forecast.
    // Without a deficit it says how long the freeze lasts, because the next month is paid in full without the player.
    // With one it asks to zone only while there is money, which is the help of a small town or of a blackout.
    // Without any it names that help, or whoever has nothing to spare would not know what to wait for.
    // Roads too: a young city has no services to spare, and it was long streets that ruined it.
    // A spare plant goes first: it costs far more than one zone brings, so a small town that only zoned often stayed stuck.
    const bulldoze = `bulldoze spare ${spare}`;
    const cure = !earn ? bulldoze : plantToSpare ? `${bulldoze}, or ${earn}` : `${earn} or ${bulldoze}`;
    warning = `Upkeep only ${fundedPercent}% paid: no growth${netFlow < 0 ? `. ${sentence(cure)}${!earn && nextUnpaid && help !== null ? ` ${help}` : ''}` : ' until a full month is paid.'}`;
  } else if (nextUnpaid || runsOut) {
    const what = nextUnpaid ? 'Next month goes unpaid and stops growth.' : `The money runs out in about ${months}.`;
    warning = `${what} ${sentence(`${earn ? `${earn} or cut` : 'cut'} spare ${spare}`)}`;
  }

  return { netFlow, fundedPercent, underfunded, runwayMonths, warning };
}
