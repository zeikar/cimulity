'use client';

/**
 * Tile inspector panel, shown when the SELECT tool clicks a tile. Renders a one-shot
 * snapshot captured at click time; it does not live-update.
 */

import { TileType, isZoneType } from '@/game/core/Tile';
import type { BuildingType } from '@/game/core/Building';
import type { TileInfo } from '@/game/engine';
import { TOOL_INFO } from '@/app/hooks/toolInfo';
import { Panel, Row } from './ui';

/** Every other tile type is also a tool, and is called what its button is called. */
function tileName(type: TileType): string {
  if (type === TileType.GRASS) return 'Grass';
  if (type === TileType.DIRT) return 'Dirt';
  return isZoneType(type) ? `${TOOL_INFO[type].name} Zone` : TOOL_INFO[type].name;
}

const BUILDING_TYPE_LABELS: Record<BuildingType, string> = {
  residential: 'Residential',
  commercial: 'Commercial',
  industrial: 'Industrial',
};

const DENSITY_LABELS: Record<0 | 1 | 2, string> = {
  0: 'Low',
  1: 'Medium',
  2: 'High',
};

export function TileInfoPanel({ info, className, onClose }: { info: TileInfo; className: string; onClose: () => void }) {
  // Round once so the branch and the displayed digits always agree — a sub-0.5%
  // penalty must fall back to plain '0%', never a red '-0%'.
  const congestionPercent = Math.round(info.congestionPenalty * 100);

  return (
    <Panel title={`Tile (${info.x}, ${info.y})`} className={className} onClose={onClose}>
        <Row label="Type">{tileName(info.type)}</Row>
        {isZoneType(info.type) && <Row label="Zone Level">{info.level}</Row>}
        <Row label="Power">
          <span className={info.powered ? 'text-good' : 'text-warn'}>
            {info.powered ? 'Powered' : 'No Power'}
          </span>
        </Row>
        <Row label="Water">
          <span className={info.watered ? 'text-good' : 'text-warn'}>
            {info.watered ? 'Watered' : 'No Water'}
          </span>
        </Row>
        <Row label="Police">
          <span className={info.isServiceSource || info.serviceCovered ? 'text-good' : 'text-warn'}>
            {info.isServiceSource ? 'Police' : `${Math.round(info.coverage * 100)}%`}
          </span>
        </Row>
        <Row label="Fire">
          <span className={info.isFireSource || info.fireServiceCovered ? 'text-good' : 'text-warn'}>
            {info.isFireSource ? 'Fire' : `${Math.round(info.fireCoverage * 100)}%`}
          </span>
        </Row>
        <Row label="Hospital">
          <span className={info.isHospitalSource || info.hospitalServiceCovered ? 'text-good' : 'text-warn'}>
            {info.isHospitalSource ? 'Hospital' : `${Math.round(info.hospitalCoverage * 100)}%`}
          </span>
        </Row>
        <Row label="School">
          <span className={info.isSchoolSource || info.schoolServiceCovered ? 'text-good' : 'text-warn'}>
            {info.isSchoolSource ? 'School' : `${Math.round(info.schoolCoverage * 100)}%`}
          </span>
        </Row>
        {/* FLOOR, not round: every LEVEL_THRESHOLDS entry is a whole percent, so a
            floored integer can never read as having cleared a threshold the stored
            value sits below. Math.round rendered 0.84891 as "85%" — the level-5 bar —
            and a player would wait forever for an upgrade that cannot fire.
            On a building tile inspectTile sources this from the lot ANCHOR, the cell
            the gates actually compare, so the digits and the gate agree on both axes. */}
        <Row label="Land Value">{Math.floor(info.landValue * 100)}%</Row>
        <Row label="Congestion Loss">
          {congestionPercent > 0 ? (
            <span className="text-warn">-{congestionPercent}%</span>
          ) : (
            '0%'
          )}
        </Row>

        {info.building && (
          <>
            <div className="mt-1.5 text-dim">Building</div>
            <Row label="Kind">{BUILDING_TYPE_LABELS[info.building.type]}</Row>
            <Row label="Level">{info.building.level}</Row>
            {/* Current tier AND the lot's ceiling, always — the ceiling is most actionable
                BELOW it (a freshly merged 2-wide lot inherits Medium but can reach High).
                At the cap the tier is not repeated ('High · max High' reads as noise);
                'at max' says the same thing without the echo. */}
            <Row label="Density">
              {info.building.density === info.building.maxDensity
                ? `${DENSITY_LABELS[info.building.density]} · at max (${info.building.lotWidth}-wide lot)`
                : `${DENSITY_LABELS[info.building.density]} · max ${DENSITY_LABELS[info.building.maxDensity]} (${info.building.lotWidth}-wide lot)`}
            </Row>
            <Row label="Capacity">{info.building.capacity}</Row>
            <Row label="Age">{info.building.age}</Row>
            <Row label="Status">
              <span className={info.building.abandoned ? 'text-warn' : 'text-good'}>
                {info.building.abandoned ? 'Abandoned' : 'Active'}
              </span>
            </Row>
          </>
        )}

        {info.structure && (
          <>
            <div className="mt-1.5 text-dim">Structure</div>
            <Row label="Kind">{TOOL_INFO[info.structure.type].name}</Row>
          </>
        )}
    </Panel>
  );
}
