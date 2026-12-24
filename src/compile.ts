/**
 * The document, once, into the shape the simulation wants.
 *
 * Every tick reads the same geometry, the same rule list and the same trigger
 * boxes. Converting units, resolving ids and sorting paint order on each of
 * sixty ticks a second would be sixty times the work for an answer that cannot
 * change, so it is done here instead and the result is frozen.
 *
 * Nothing in a compiled game is mutable. The runtime keeps its own state - the
 * variables, where the player is, which dialog is open - and reads this for
 * everything that was authored. That split is what makes two runtimes able to
 * share one compiled game, and what makes a snapshot safe to hand to a host
 * that might keep it.
 */

import type {
  CompiledEntity,
  CompiledGame,
  CompiledRule,
} from "./types"
import { TICK_RATE, type GameDocument, type VariableValue } from "./schema"
import { boxOf, stepPerTick, toMilli, type Box } from "./world"

const boxFor = (
  position: readonly [number, number],
  bounds: readonly [number, number, number, number]
): Box =>
  boxOf(
    toMilli(position[0] + bounds[0]),
    toMilli(position[1] + bounds[1]),
    toMilli(bounds[2]),
    toMilli(bounds[3])
  )

/**
 * Prepare a validated document for play.
 *
 * Call `validateGameDocument` first. This trusts what it is given: it is the
 * step after the boundary, not part of it, and duplicating the checks here
 * would mean two places to keep in step and two places for them to disagree.
 */
export function compileGameDocument(document: GameDocument): CompiledGame {
  const tickRate = document.settings.tick_rate ?? TICK_RATE

  const entities: CompiledEntity[] = document.entities.map((entity, order) => {
    const position: [number, number] = [entity.position[0], entity.position[1]]
    return Object.freeze({
      id: entity.id,
      order,
      z: entity.z ?? 0,
      startsHidden: entity.hidden === true,
      position,
      start: {
        x: toMilli(position[0]),
        y: toMilli(position[1]),
      },
      body: entity.body
        ? Object.freeze({
            kind: entity.body.kind,
            bounds: entity.body.bounds,
            /** At the entity's authored position. The player's moves. */
            box: boxFor(position, entity.body.bounds),
          })
        : null,
      trigger: entity.trigger
        ? Object.freeze({ bounds: entity.trigger.bounds, box: boxFor(position, entity.trigger.bounds) })
        : null,
      controller: entity.controller
        ? Object.freeze({
            kind: entity.controller.kind,
            speed: entity.controller.speed,
            /** Rounded once, here, rather than accumulated sixty times a second. */
            step: stepPerTick(entity.controller.speed, tickRate),
          })
        : null,
      visuals: Object.freeze((entity.visuals ?? []).map((v) => Object.freeze({ ...v }))),
    }) as CompiledEntity
  })

  /**
   * Paint order: z ascending, then the order they were declared.
   *
   * Declaration order is the tie-break because that is how Motion draws an
   * annotation array, so a document that gives everything the same z gets the
   * order it was written in - which is what an author expects and what the
   * GeoStory side already does.
   */
  const painted = [...entities].sort((a, b) => (a.z === b.z ? a.order - b.order : a.z - b.z))

  const solids = entities.filter((e) => e.body?.kind === "solid")
  const triggers = entities.filter((e) => e.trigger !== null)

  const variables: Record<string, VariableValue> = {}
  const specs = document.variables ?? {}
  for (const name of Object.keys(specs)) variables[name] = specs[name].initial

  const rules: CompiledRule[] = (document.rules ?? []).map((rule, order) =>
    Object.freeze({ ...rule, order })
  ) as CompiledRule[]

  const player = entities.find((e) => e.id === document.settings.player_id)
  if (!player) {
    // Validation refuses this, so reaching it means the caller skipped it.
    throw new Error(
      `compileGameDocument: no entity called \`${document.settings.player_id}\`. Run validateGameDocument first.`
    )
  }

  return Object.freeze({
    document,
    meta: document.game,
    world: Object.freeze({
      width: document.world.width,
      height: document.world.height,
      background: document.world.background,
      widthMilli: toMilli(document.world.width),
      heightMilli: toMilli(document.world.height),
    }),
    tickRate,
    player,
    entities: Object.freeze(entities),
    painted: Object.freeze(painted),
    solids: Object.freeze(solids),
    triggers: Object.freeze(triggers),
    byId: new Map(entities.map((e) => [e.id, e])),
    dialogs: Object.freeze((document.dialogs ?? []).map((d) => Object.freeze({ ...d }))),
    rules: Object.freeze(rules),
    specs: Object.freeze(specs),
    initialVariables: Object.freeze(variables),
  }) as CompiledGame
}
