/**
 * Moving one box past some stationary ones without going through them.
 *
 * WHY SWEPT AND NOT STEP-AND-TEST. The naive version moves the box, notices it
 * is overlapping a wall, and pushes it back out. That works until the box
 * moves further in one tick than the wall is thick, at which point it arrives
 * on the far side having overlapped nothing at any moment that was checked.
 * At 180 units a second the player covers three units a tick, so a wall two
 * units thick is already permeable - and the bug only shows up on the one
 * frame the browser was busy, which makes it the kind of bug that gets closed
 * as unreproducible.
 *
 * So instead: for each axis, find how far the box can travel before it would
 * first touch something, and travel that far. The box never occupies an
 * overlapping position, so there is nothing to push out of, and no speed makes
 * it pass through anything.
 *
 * X THEN Y, DOCUMENTED. Resolving the axes in a fixed order is what produces
 * the corner slide players expect: pushed diagonally into a wall, the blocked
 * axis stops and the free one keeps going, so you slide along the wall rather
 * than sticking to it. The order matters when both axes are blocked by
 * different things, and X first is simply the choice - stated here because an
 * unstated choice is one that changes by accident.
 *
 * Boxes are half-open, so coming to rest exactly against a wall is not
 * overlapping it. That is what lets a stopped box start moving again next
 * tick instead of being judged already-inside and frozen.
 */

import { moved, overlaps, type Box, type Milli } from "./world"

export interface Obstacle {
  readonly id: string
  readonly box: Box
}

export interface Resolution {
  /** Where the box ended up. */
  readonly box: Box
  readonly dx: Milli
  readonly dy: Milli
  /** Obstacles that stopped it, in the order the axes were resolved. */
  readonly blockedBy: readonly string[]
}

/**
 * How far along one axis the box may move before it meets something.
 *
 * Only obstacles that overlap on the *other* axis can be in the way, which is
 * the whole of the separating-axis idea: if two boxes do not share any range
 * of y, no amount of travel in x brings them together.
 */
function sweepX(box: Box, dx: Milli, obstacles: readonly Obstacle[]): {
  dx: Milli
  hit: string | null
} {
  if (dx === 0) return { dx: 0, hit: null }
  let limit = dx
  let hit: string | null = null

  for (const obstacle of obstacles) {
    const other = obstacle.box
    // Not overlapping in y: cannot be reached by moving in x.
    if (box.bottom <= other.top || other.bottom <= box.top) continue

    if (dx > 0) {
      const gap = other.left - box.right
      if (gap >= 0 && gap < limit) {
        limit = gap
        hit = obstacle.id
      }
    } else {
      const gap = other.right - box.left // negative or zero
      if (gap <= 0 && gap > limit) {
        limit = gap
        hit = obstacle.id
      }
    }
  }

  return { dx: limit, hit }
}

function sweepY(box: Box, dy: Milli, obstacles: readonly Obstacle[]): {
  dy: Milli
  hit: string | null
} {
  if (dy === 0) return { dy: 0, hit: null }
  let limit = dy
  let hit: string | null = null

  for (const obstacle of obstacles) {
    const other = obstacle.box
    if (box.right <= other.left || other.right <= box.left) continue

    if (dy > 0) {
      const gap = other.top - box.bottom
      if (gap >= 0 && gap < limit) {
        limit = gap
        hit = obstacle.id
      }
    } else {
      const gap = other.bottom - box.top
      if (gap <= 0 && gap > limit) {
        limit = gap
        hit = obstacle.id
      }
    }
  }

  return { dy: limit, hit }
}

/**
 * Move `box` by `(dx, dy)`, stopped by obstacles and by the world's edges.
 *
 * The world is a wall on all four sides. It is clamped rather than swept,
 * because an edge cannot be tunnelled through - there is nothing on the far
 * side to arrive at.
 */
export function resolve(
  box: Box,
  dx: Milli,
  dy: Milli,
  obstacles: readonly Obstacle[],
  world: { widthMilli: Milli; heightMilli: Milli }
): Resolution {
  const blockedBy: string[] = []

  const x = sweepX(box, dx, obstacles)
  if (x.hit) blockedBy.push(x.hit)
  let next = moved(box, x.dx, 0)

  // The world's edges, in x.
  let clampedX = x.dx
  if (next.left < 0) {
    clampedX -= next.left
    next = moved(box, clampedX, 0)
  } else if (next.right > world.widthMilli) {
    clampedX -= next.right - world.widthMilli
    next = moved(box, clampedX, 0)
  }

  const y = sweepY(next, dy, obstacles)
  if (y.hit) blockedBy.push(y.hit)
  let after = moved(next, 0, y.dy)

  let clampedY = y.dy
  if (after.top < 0) {
    clampedY -= after.top
    after = moved(next, 0, clampedY)
  } else if (after.bottom > world.heightMilli) {
    clampedY -= after.bottom - world.heightMilli
    after = moved(next, 0, clampedY)
  }

  return { box: after, dx: clampedX, dy: clampedY, blockedBy }
}

/** Which of these trigger boxes the moving box is inside, by id. */
export function overlapping(box: Box, triggers: readonly Obstacle[]): Set<string> {
  const inside = new Set<string>()
  for (const trigger of triggers) {
    if (overlaps(box, trigger.box)) inside.add(trigger.id)
  }
  return inside
}
