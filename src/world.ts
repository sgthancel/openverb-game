/**
 * Numbers, and the one place they are allowed to be awkward.
 *
 * WHY INTEGERS. A game that records what the player did and replays it later
 * has to land in the same place both times, and floating point does not
 * promise that across engines or platforms. Replay is not in 0.1.0 - there is
 * no hashing, no checkpoint stream, nothing to verify against - but the
 * decision that makes replay possible later is the decision about how a
 * position is stored, and that one cannot be deferred. Store positions as
 * floats now and adding verification later means rewriting the core.
 *
 * So positions, sizes and displacements are integers, in thousandths of a
 * logical unit, everywhere inside the simulation. A player at x = 80.5 is
 * stored as 80500. Nothing in the authoritative state is fractional, every
 * arithmetic operation is exact, and two runs of the same inputs cannot
 * disagree.
 *
 * The cost is this file. Everything else reads whole numbers and compares
 * them, which is simpler than carrying an epsilon around.
 *
 * WHERE FLOATS ARE FINE. Rendering. The adapter divides by the world size to
 * get a percentage and hands that to a canvas, which is approximate by
 * nature. Nothing reads a drawn pixel back.
 */

/** Thousandths of a logical unit. */
export const MILLI = 1000

/** A logical unit count as the simulation stores it. */
export type Milli = number

export const toMilli = (units: number): Milli => Math.round(units * MILLI)
export const fromMilli = (value: Milli): number => value / MILLI

/**
 * An axis-aligned box, in milliunits, in world space.
 *
 * Half-open: a box spans `[left, right)` and `[top, bottom)`, so two boxes
 * that share an edge do not overlap. A player walking up to a wall stops
 * touching it and is not considered inside it, which is the behaviour every
 * trigger and every collision check below depends on.
 */
export interface Box {
  left: Milli
  top: Milli
  right: Milli
  bottom: Milli
}

export const boxOf = (x: Milli, y: Milli, width: Milli, height: Milli): Box => ({
  left: x,
  top: y,
  right: x + width,
  bottom: y + height,
})

/** Do these boxes share any area? Touching edges do not count. */
export function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

export const widthOf = (box: Box): Milli => box.right - box.left
export const heightOf = (box: Box): Milli => box.bottom - box.top

export const moved = (box: Box, dx: Milli, dy: Milli): Box => ({
  left: box.left + dx,
  top: box.top + dy,
  right: box.right + dx,
  bottom: box.bottom + dy,
})

/**
 * Diagonal movement, without the speed bonus.
 *
 * Holding two directions at once would otherwise travel 1.414 times as far
 * per tick as holding one. The multiplier is a whole number of thousandths
 * rather than `Math.SQRT1_2`, so the result is the same integer on every
 * machine: 707/1000 is within 0.01% of the real value, which no player will
 * ever feel and every replay will reproduce.
 */
export const DIAGONAL_NUMERATOR = 707
export const DIAGONAL_DENOMINATOR = 1000

export function diagonal(step: Milli): Milli {
  return Math.round((step * DIAGONAL_NUMERATOR) / DIAGONAL_DENOMINATOR)
}

/**
 * How far a thing moving at `speed` logical units per second travels in one
 * tick, rounded once at compile time rather than accumulated per frame.
 *
 * Rounding here means a speed that does not divide evenly into the tick rate
 * is slightly wrong in a fixed, documented way, rather than drifting. At 60
 * ticks and 180 units/second that is exactly 3000 milliunits a tick; at 100
 * units/second it is 1667 instead of 1666.67, which is a sixtieth of a unit
 * per second fast.
 */
export function stepPerTick(speed: number, tickRate: number): Milli {
  return Math.round((speed * MILLI) / tickRate)
}

/** Clamp an integer into a range, inclusive. */
export function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value
}

/**
 * Stable ordering for anything that emits events.
 *
 * Code-unit order, not locale order: `localeCompare` depends on the host's
 * collation tables, so two machines could put two trigger events in two
 * different orders and only one of them would match a recorded run.
 */
export function byId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}
