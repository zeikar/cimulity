export type Frontage = 'N' | 'S' | 'E' | 'W';

export function isFrontage(v: unknown): v is Frontage {
  return v === 'N' || v === 'S' || v === 'E' || v === 'W';
}

export type Rect = { x: number; y: number; w: number; h: number };

/** Full WxH rect, anchor at NW corner, W,H ∈ {1..`longest`}, no holes/dupes/extras. */
export function isCanonicalFootprintRect(
  footprint: ReadonlyArray<{ x: number; y: number }>,
  anchor: { x: number; y: number },
  longest = 4,
): boolean {
  if (footprint.length === 0) return false;

  let minX = footprint[0].x;
  let maxX = footprint[0].x;
  let minY = footprint[0].y;
  let maxY = footprint[0].y;

  for (const c of footprint) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }

  const W = maxX - minX + 1;
  const H = maxY - minY + 1;

  if (W < 1 || W > longest || H < 1 || H > longest) return false;
  if (anchor.x !== minX || anchor.y !== minY) return false;
  if (footprint.length !== W * H) return false;

  const seen = new Set<string>();
  for (const c of footprint) {
    seen.add(`${c.x},${c.y}`);
  }
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!seen.has(`${x},${y}`)) return false;
    }
  }

  return true;
}

export function lotBboxOf(footprint: ReadonlyArray<{ x: number; y: number }>): Rect {
  let minX = footprint[0].x, minY = footprint[0].y;
  let maxX = footprint[0].x, maxY = footprint[0].y;
  for (const c of footprint) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * The street corner of a building: it grows away from it, so it stays where it is until a merge. Everything that has a
 * degree is read here.
 */
export function streetCorner({ x, y, w, h }: Rect, frontage: Frontage): { x: number; y: number } {
  return { x: frontage === 'E' ? x + w - 1 : x, y: frontage === 'S' ? y + h - 1 : y };
}

export function contains({ x, y, w, h }: Rect, at: { x: number; y: number }): boolean {
  return at.x >= x && at.x < x + w && at.y >= y && at.y < y + h;
}

export function containsRect({ x, y, w, h }: Rect, inner: Rect): boolean {
  return inner.x >= x && inner.y >= y && inner.x + inner.w <= x + w && inner.y + inner.h <= y + h;
}

/** What is left of a lot when it loses the row of `cut` and all land behind it. */
export function lotInFrontOf({ x, y, w, h }: Rect, frontage: Frontage, cut: { x: number; y: number }): Rect {
  switch (frontage) {
    case 'N': return { x, y, w, h: cut.y - y };
    case 'S': return { x, y: cut.y + 1, w, h: y + h - cut.y - 1 };
    case 'W': return { x, y, w: cut.x - x, h };
    case 'E': return { x: cut.x + 1, y, w: x + w - cut.x - 1, h };
  }
}

/** The rectangle two others make together, or null when they do not make one without a gap. */
export function exactUnion(a: Rect, b: Rect): Rect | null {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.max(a.x + a.w, b.x + b.w) - x;
  const h = Math.max(a.y + a.h, b.y + b.h) - y;
  return w * h === a.w * a.h + b.w * b.h ? { x, y, w, h } : null;
}

export function isCanonicalRect(rect: Rect): boolean {
  return (
    Number.isInteger(rect.x) && rect.x >= 0 &&
    Number.isInteger(rect.y) && rect.y >= 0 &&
    Number.isInteger(rect.w) && rect.w >= 1 &&
    Number.isInteger(rect.h) && rect.h >= 1
  );
}

export function isStructureRectInLot(
  structureRect: Rect,
  lot: Rect,
  frontage: Frontage,
): boolean {
  if (!isCanonicalRect(structureRect)) return false;

  const sr = structureRect;
  if (sr.x < lot.x || sr.y < lot.y) return false;
  if (sr.x + sr.w > lot.x + lot.w) return false;
  if (sr.y + sr.h > lot.y + lot.h) return false;

  // Frontage-edge pinning + width-axis full-span.
  switch (frontage) {
    case 'N':
      return sr.y === lot.y && sr.x === lot.x && sr.w === lot.w;
    case 'S':
      return sr.y + sr.h === lot.y + lot.h && sr.x === lot.x && sr.w === lot.w;
    case 'W':
      return sr.x === lot.x && sr.y === lot.y && sr.h === lot.h;
    case 'E':
      return sr.x + sr.w === lot.x + lot.w && sr.y === lot.y && sr.h === lot.h;
  }
}
