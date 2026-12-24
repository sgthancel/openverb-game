/**
 * Faults a document can have while validating perfectly.
 *
 * Validation answers "will this run". This answers "is this worth playing",
 * which is a softer question with no single right answer - so everything here
 * is a warning and nothing here stops a game.
 *
 * The distinction earns its keep because the two get confused. A game with a
 * wall nobody can reach is not broken; a game with no ending is. Keeping the
 * second in `validate.ts` as an error and the first here as a warning means a
 * host can refuse to run the broken one and still offer the odd one.
 */

import type { Finding } from "./parse"
import type { Entity, GameDocument } from "./schema"
import { boxOf, overlaps, toMilli } from "./world"

const warn = (rule: string, where: string, message: string): Finding => ({
  rule,
  severity: "warn",
  where,
  message,
})

const boxFor = (entity: Entity, bounds: readonly number[]) =>
  boxOf(
    toMilli(entity.position[0] + bounds[0]),
    toMilli(entity.position[1] + bounds[1]),
    toMilli(bounds[2]),
    toMilli(bounds[3])
  )

export function lintGame(document: GameDocument): Finding[] {
  const findings: Finding[] = []
  const entities = Array.isArray(document.entities) ? document.entities : []
  const world = document.world

  for (const entity of entities) {
    if (!entity?.position || !world) continue

    /**
     * A shape drawn outside the world is drawn outside the frame.
     *
     * Canvas space is percentages, and a percentage over 100 is off the edge.
     * The renderer will happily compute it; nobody will ever see it.
     */
    for (const visual of entity.visuals ?? []) {
      const geometry = visual.geometry
      if (!geometry) continue
      const points: number[][] =
        geometry.type === "Point"
          ? [geometry.coordinates as number[]]
          : geometry.type === "LineString"
            ? (geometry.coordinates as number[][])
            : ((geometry.coordinates as number[][][]) ?? []).flat()
      const outside = points.some((p) => {
        if (!Array.isArray(p) || p.length < 2) return false
        const x = entity.position[0] + p[0]
        const y = entity.position[1] + p[1]
        return x < 0 || y < 0 || x > world.width || y > world.height
      })
      if (outside) {
        findings.push(
          warn(
            "shape-off-screen",
            `entities.${entity.id}.visuals.${visual.id}`,
            `Part of \`${visual.id}\` falls outside the ${world.width}×${world.height} world, so that part is off the frame.`
          )
        )
      }
    }

    /**
     * A trigger thin enough to be stepped over.
     *
     * The player moves a fixed distance per tick and a trigger is tested at
     * the position the tick ended on, so a trigger narrower than one step can
     * be crossed without ever being inside it. It depends on where the player
     * started, which makes it the kind of fault that works in testing and
     * fails for somebody else.
     */
    const controller = entities.find((e) => e.id === document.settings?.player_id)?.controller
    if (entity.trigger && controller) {
      const perTick = controller.speed / (document.settings?.tick_rate ?? 60)
      const [, , w, h] = entity.trigger.bounds
      if (Math.min(w, h) <= perTick) {
        findings.push(
          warn(
            "trigger-too-thin",
            `entities.${entity.id}.trigger`,
            `\`${entity.id}\` is ${Math.min(w, h)} units across its narrow side and the player covers ${perTick.toFixed(2)} units a tick, so it can be stepped over without firing. Make it at least twice the step.`
          )
        )
      }
    }

    /** A trigger inside a wall is a trigger nothing can reach. */
    if (entity.trigger) {
      for (const other of entities) {
        if (other === entity || other.body?.kind !== "solid") continue
        if (!other.position) continue
        if (overlaps(boxFor(entity, entity.trigger.bounds), boxFor(other, other.body.bounds))) {
          findings.push(
            warn(
              "trigger-inside-solid",
              `entities.${entity.id}.trigger`,
              `\`${entity.id}\`'s trigger overlaps the solid \`${other.id}\`, so part of it cannot be walked into.`
            )
          )
        }
      }
    }
  }

  return findings
}
