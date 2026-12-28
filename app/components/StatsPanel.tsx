// StatsPanel: the city's exact numbers, the choice of the tax rate and five sparkline charts.

import { isShort } from '@/game/core/powerPlants';
import type { TaxRate } from '@/game/core/taxes';
import { BUILDING_UPKEEP_PER_LEVEL } from '@/game/core/World';
import type { TickUpdate } from '@/game/engine';
import type { BudgetStatus } from '@/app/hooks/budgetStatus';
import { happinessRows } from '@/app/hooks/happinessText';
import type { LaborStatus } from '@/app/hooks/laborStatus';
import type { MigrationStatus } from '@/app/hooks/migrationStatus';
import type { StatsSample } from '@/app/hooks/sampleStats';
import { taxText } from '@/app/hooks/taxText';
import { formatNumber, percentDown, powerText, shortPrice } from '@/app/hooks/toolInfo';
import { StatChart } from './StatChart';
import { BUTTON, ON, Panel, Row } from './ui';

interface StatsPanelProps {
  sim: TickUpdate;
  budget: BudgetStatus;
  labor: LaborStatus;
  migration: MigrationStatus;
  samples: StatsSample[];
  className: string;
  onTax: (rate: TaxRate) => void;
  onClose: () => void;
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

export function StatsPanel({ sim, budget, labor, migration, samples, className, onTax, onClose }: StatsPanelProps) {
  const { date, demand } = sim;
  const tax = taxText(sim);
  const parts = happinessRows(sim);
  return (
    <Panel title="Stats" note={`Year ${date.year}, Month ${date.month}, Day ${date.day}`} className={className} onClose={onClose}>
      {/* First, because the happiness figure in the bar opens this panel, and a phone shows only the top of it. */}
      <Row label="Happiness">{percentDown(sim.happiness)}</Row>
      {parts && (
        <div className="grid grid-cols-[minmax(max-content,1fr)_1fr] gap-x-3 text-[12px]">
          {parts.map(({ label, value }) => <Row key={label} label={label}>{value}</Row>)}
        </div>
      )}
      <div className="my-1.5 border-t border-line" />
      <Row label="Demand">R {percent(demand.residential)}, C {percent(demand.commercial)}, I {percent(demand.industrial)}</Row>
      <Row label="Tax income">{formatNumber(sim.monthlyIncome)} a month</Row>
      {sim.railRiders + sim.subwayRiders + sim.busRiders > 0 && <Row label="Fares">{formatNumber(sim.monthlyFares)} a month</Row>}
      {sim.monthlyVisitorIncome > 0 && <Row label="Visitors spend">{formatNumber(sim.monthlyVisitorIncome)} a month</Row>}
      {sim.blackout !== null && sim.blackout.lostTax > 0 && <Row label="Lost without power"><span className="font-medium text-bad">{formatNumber(sim.blackout.lostTax)} a month</span></Row>}
      {sim.power.supply > 0 && <Row label="Power in use"><span className={isShort(sim.power) ? 'font-medium text-bad' : ''}>{powerText(sim.power)}</span></Row>}
      <Row label="Upkeep">{formatNumber(sim.monthlyUpkeep)} a month</Row>
      <Row label="Upkeep paid last month"><span className={budget.underfunded ? 'font-medium text-bad' : ''}>{budget.fundedPercent}%</span></Row>
      {tax && (
        <>
          <p className="mt-1.5 text-dim">Tax rate</p>
          <div role="group" aria-label="Tax rate" className="mt-1 grid grid-cols-3 gap-1">
            {tax.buttons.map(({ rate, name, net, chosen }) => (
              <button key={rate} aria-pressed={chosen} className={`${BUTTON} h-11 ${chosen ? ON : ''}`} onClick={() => onTax(rate)}>
                <span className="block">{name}</span>
                {/* Red is too dark to read on the green of the chosen button. */}
                <span className={`block text-[12px] ${net < 0 && !chosen ? 'font-medium text-bad' : ''}`}>{net > 0 && '+'}{formatNumber(net)}</span>
              </button>
            ))}
          </div>
          {/* Next to the buttons: on a phone the lines below them can lie under the edge of the sheet. */}
          {tax.starts && <p className="pt-1.5 text-[12px]">{tax.starts}</p>}
          {tax.lines.map((line) => <p key={line} className="pt-1 text-[12px] text-dim">{line}</p>)}
        </>
      )}
      {/* Below the tax: above it, the line would push the buttons out of the sheet of a phone. */}
      {sim.milestone > 0 && <p className="pt-1 text-[12px] text-dim">Upkeep of taller buildings: {BUILDING_UPKEEP_PER_LEVEL} a person for each level above 1.</p>}
      <div className="my-1.5 border-t border-line" />
      <Row label="Workers">{formatNumber(labor.workforce)}</Row>
      <Row label="Without a job">{formatNumber(labor.withoutJobs)} ({labor.ratePercent}%)</Row>
      {/* jobsCapacity includes road-less capacity that can never fill, so open counts unfilled slots rather than hireable vacancies. */}
      <Row label="Jobs">{formatNumber(labor.jobsCapacity)}, {formatNumber(labor.openings)} open</Row>
      {sim.railRiders > 0 && <Row label="Take the train">{formatNumber(sim.railRiders)} ({percent(sim.railRiders / sim.employed)})</Row>}
      {sim.subwayEntrances > 0 && <Row label="Take the subway">{formatNumber(sim.subwayRiders)} ({percent(sim.subwayRiders / Math.max(1, sim.employed))})</Row>}
      {sim.busStops > 0 && <Row label="Take the bus">{formatNumber(sim.busRiders)} ({percent(sim.busRiders / Math.max(1, sim.employed))})</Row>}
      <Row label="Homes fill">{migration.text}</Row>
      {/* Population and jobs both sum buildingCapacity(), so population is workers plus jobs, not only the people who live here. */}
      <p className="pt-0.5 text-[12px] text-dim">Population counts homes and workplaces.</p>
      <div className="mt-1.5 border-t border-line" />
      {/* Every chart has its own scale, so compare the time of two bumps, not their height. The dim numbers are its lowest and highest value. */}
      <StatChart label="Population" color="var(--color-good)" values={samples.map((s) => s.population)} kind="amount" format={formatNumber} formatRange={shortPrice} />
      <StatChart label="Money" color="var(--color-blue)" values={samples.map((s) => s.money)} kind="amount" format={formatNumber} formatRange={shortPrice} />
      <StatChart label="Happiness" color="var(--color-warn)" values={samples.map((s) => s.happiness)} kind="share" format={percentDown} />
      <StatChart label="Traffic" color="var(--color-bad)" values={samples.map((s) => s.congestion)} kind="share" format={percent} />
      <StatChart label="Unemployment" color="var(--color-violet)" values={samples.map((s) => s.unemploymentRate)} kind="share" format={percent} />
    </Panel>
  );
}
