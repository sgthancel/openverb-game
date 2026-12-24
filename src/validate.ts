/**
 * Everything a document can get wrong while parsing perfectly.
 *
 * Parsing says the text was YAML. This says the game makes sense: that every
 * id a rule names exists, that a predicate compares a variable against a value
 * of its own type, that the player is not standing inside a wall, and that the
 * vocabulary the document uses is vocabulary this runtime honours.
 *
 * THE CHECK THIS FILE IS REALLY FOR is the last one: `no-finish`. A document
 * can satisfy every schema, every reference and every type, and still contain
 * no rule that ever ends the game - at which point it is not a game, it is a
 * room. That fault is invisible to a type system, invisible to a renderer, and
 * obvious to anyone who plays it for thirty seconds. It is exactly the class
 * of fault that cost this project a week on the GeoStory side, where seven of
 * thirteen annotations in a generated story were never listed by any scene and
 * everything reported fine.
 *
 * Errors mean the document will not run. Warnings mean it will run and
 * probably disappoint - an option no rule answers, a variable nothing reads, a
 * dialog nothing opens. Both are reported; only errors stop it.
 */

import {
  COMPARISON_CAPABILITIES,
  EFFECT_CAPABILITIES,
  EVENT_CAPABILITIES,
  STYLE_CAPABILITIES,
  VARIABLE_CAPABILITIES,
  VISUAL_CAPABILITIES,
  namesOf,
  runs,
  shortfall,
} from "./capabilities"
import type { Finding } from "./parse"
import {
  LIMITS,
  REQUIRED_TOP_LEVEL,
  TICK_RATE,
  type Bounds,
  type Entity,
  type GameDocument,
  type VariableSpec,
  type VariableValue,
  type Visual,
} from "./schema"
import { boxOf, overlaps, toMilli } from "./world"

export interface ValidationResult {
  valid: boolean
  findings: Finding[]
}

/**
 * Safe in a composite annotation id.
 *
 * The Motion adapter addresses a shape as `entity:visual`, so a colon in
 * either half would make two different pairs produce the same id and the
 * renderer would draw one of them twice. Reserving the delimiter is cheaper
 * than escaping it.
 */
const ID = /^[A-Za-z0-9_-]+$/

class Checker {
  readonly findings: Finding[] = []

  error(rule: string, where: string, message: string): void {
    this.findings.push({ rule, severity: "error", where, message })
  }

  warn(rule: string, where: string, message: string): void {
    this.findings.push({ rule, severity: "warn", where, message })
  }

  /** True when the value is a finite number. */
  finite(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value)
  }

  id(value: unknown, where: string, what: string): boolean {
    if (typeof value !== "string" || value.length === 0) {
      this.error("missing-id", where, `${what} needs an id.`)
      return false
    }
    if (!ID.test(value)) {
      this.error(
        "bad-id",
        where,
        `\`${value}\` uses something other than letters, digits, hyphen and underscore. A colon in particular is reserved: the renderer addresses a shape as \`entity:visual\`.`
      )
      return false
    }
    return true
  }

  unique(values: string[], where: string, what: string): void {
    const seen = new Set<string>()
    for (const value of values) {
      if (seen.has(value)) {
        this.error("duplicate-id", where, `Two ${what} are both called \`${value}\`.`)
      }
      seen.add(value)
    }
  }

  bounds(value: unknown, where: string): value is Bounds {
    if (!Array.isArray(value) || value.length !== 4 || !value.every((n) => this.finite(n))) {
      this.error(
        "bad-bounds",
        where,
        "Bounds are `[offsetX, offsetY, width, height]`, four finite numbers."
      )
      return false
    }
    const [, , width, height] = value as number[]
    if (width <= 0 || height <= 0) {
      this.error("bad-bounds", where, `Width and height must be positive; got ${width}×${height}.`)
      return false
    }
    return true
  }
}

function typeOfValue(value: VariableValue): string {
  return typeof value === "number" ? "integer" : typeof value
}

/** Validate one game document against this runtime. */
export function validateGameDocument(document: GameDocument): ValidationResult {
  const check = new Checker()

  for (const field of REQUIRED_TOP_LEVEL) {
    if (document[field] === undefined) {
      check.error("missing-field", field, `A game document needs \`${field}\`.`)
    }
  }

  /* -- The world ------------------------------------------------------- */

  const world = document.world as GameDocument["world"] | undefined
  if (world) {
    const { width, height } = world
    if (!check.finite(width) || !check.finite(height) || width <= 0 || height <= 0) {
      check.error("bad-world", "world", "The world needs a positive width and height.")
    } else {
      if (width > LIMITS.worldUnits || height > LIMITS.worldUnits) {
        check.error(
          "world-too-large",
          "world",
          `The world is ${width}×${height} and the limit is ${LIMITS.worldUnits} on a side.`
        )
      }
      /**
       * 16:9, because canvas space is percentages of whatever frame the host
       * gives it. A 4:3 world drawn into a 16:9 frame does not letterbox, it
       * stretches - every square becomes a rectangle and nothing reports it.
       * Refusing is kinder than distorting.
       */
      const ratio = width / height
      if (Math.abs(ratio - 16 / 9) > 0.01) {
        check.error(
          "not-sixteen-nine",
          "world",
          `0.1.0 draws a 16:9 world. ${width}×${height} is ${ratio.toFixed(3)}:1; for this width the height is ${Math.round((width * 9) / 16)}.`
        )
      }
    }
  }

  const settings = document.settings as GameDocument["settings"] | undefined
  if (settings) {
    const rate = settings.tick_rate
    if (rate !== undefined && rate !== TICK_RATE) {
      check.error(
        "bad-tick-rate",
        "settings.tick_rate",
        `0.1.0 runs at ${TICK_RATE} ticks a second and nothing else. Remove the field or set it to ${TICK_RATE}.`
      )
    }
  }

  /* -- Variables ------------------------------------------------------- */

  const variables = (document.variables ?? {}) as Record<string, VariableSpec>
  const names = Object.keys(variables)
  if (names.length > LIMITS.variables) {
    check.error(
      "too-many-variables",
      "variables",
      `${names.length} variables; the limit is ${LIMITS.variables}.`
    )
  }
  for (const name of names) {
    const where = `variables.${name}`
    const spec = variables[name]
    if (!spec || typeof spec !== "object") {
      check.error("bad-variable", where, "A variable is `{ type, initial }`.")
      continue
    }
    if (!runs(VARIABLE_CAPABILITIES, spec.type)) {
      const note = shortfall(VARIABLE_CAPABILITIES, spec.type)
      check.error(
        "unsupported-variable-type",
        `${where}.type`,
        note ??
          `\`${spec.type}\` is not a variable type. This runtime has: ${namesOf(VARIABLE_CAPABILITIES).join(", ")}.`
      )
      continue
    }
    if (typeOfValue(spec.initial as VariableValue) !== spec.type) {
      check.error(
        "wrong-initial-type",
        `${where}.initial`,
        `\`${name}\` is ${spec.type} but starts as ${typeOfValue(spec.initial as VariableValue)}.`
      )
    }
    if (spec.type === "integer") {
      if (typeof spec.initial === "number" && !Number.isSafeInteger(spec.initial)) {
        check.error("not-an-integer", `${where}.initial`, `${spec.initial} is not a whole number.`)
      }
      const low = spec.min
      const high = spec.max
      if (low !== undefined && high !== undefined && low > high) {
        check.error("empty-range", where, `min ${low} is above max ${high}.`)
      }
      if (
        typeof spec.initial === "number" &&
        ((low !== undefined && spec.initial < low) || (high !== undefined && spec.initial > high))
      ) {
        check.error(
          "initial-out-of-range",
          `${where}.initial`,
          `\`${name}\` starts at ${spec.initial}, outside its declared range.`
        )
      }
    }
    if (spec.type === "string" && typeof spec.initial === "string") {
      if (spec.initial.length > LIMITS.stringLength) {
        check.error(
          "string-too-long",
          `${where}.initial`,
          `${spec.initial.length} characters; the limit is ${LIMITS.stringLength}.`
        )
      }
    }
  }

  const meta = document.game as GameDocument["game"] | undefined
  for (const name of meta?.status_variables ?? []) {
    if (!variables[name]) {
      check.error(
        "unknown-status-variable",
        "game.status_variables",
        `\`${name}\` is named for the status row and is not a variable.`
      )
    }
  }

  /* -- Entities -------------------------------------------------------- */

  const entities = (Array.isArray(document.entities) ? document.entities : []) as Entity[]
  if (entities.length > LIMITS.entities) {
    check.error(
      "too-many-entities",
      "entities",
      `${entities.length} entities; the limit is ${LIMITS.entities}.`
    )
  }
  check.unique(
    entities.map((e) => String(e?.id)),
    "entities",
    "entities"
  )

  const byId = new Map<string, Entity>()
  let dynamic = 0
  let visualCount = 0

  entities.forEach((entity, index) => {
    const where = `entities[${index}]`
    if (!entity || typeof entity !== "object") {
      check.error("bad-entity", where, "An entity is a mapping.")
      return
    }
    if (check.id(entity.id, `${where}.id`, "An entity")) byId.set(entity.id, entity)

    if (
      !Array.isArray(entity.position) ||
      entity.position.length !== 2 ||
      !entity.position.every((n) => check.finite(n))
    ) {
      check.error("bad-position", `${where}.position`, "A position is `[x, y]` in world units.")
    }

    if (entity.z !== undefined && !Number.isSafeInteger(entity.z)) {
      check.error("bad-z", `${where}.z`, "`z` is a whole number.")
    }

    if (entity.body) {
      const body = entity.body
      if (body.kind !== "solid" && body.kind !== "dynamic") {
        check.error(
          "bad-body",
          `${where}.body.kind`,
          `A body is \`solid\` or \`dynamic\`; got \`${body.kind}\`.`
        )
      }
      check.bounds(body.bounds, `${where}.body.bounds`)
      if (body.kind === "dynamic") dynamic += 1
      if (entity.trigger) {
        check.error(
          "body-and-trigger",
          where,
          body.kind === "solid"
            ? "A solid body blocks the player, so its own trigger can never be entered. Put the trigger on a separate entity beside it."
            : "The moving body cannot trigger itself. Put the trigger on what it walks into."
        )
      }
    }

    if (entity.trigger) check.bounds(entity.trigger.bounds, `${where}.trigger.bounds`)

    if (entity.controller) {
      const controller = entity.controller
      if (controller.kind !== "top_down") {
        check.error(
          "unsupported-controller",
          `${where}.controller.kind`,
          "`top_down` is the only controller in 0.1.0: eight directions, constant speed, no gravity."
        )
      }
      if (!check.finite(controller.speed) || controller.speed <= 0) {
        check.error("bad-speed", `${where}.controller.speed`, "Speed is positive, in units a second.")
      } else if (controller.speed > LIMITS.speed) {
        check.error(
          "speed-too-high",
          `${where}.controller.speed`,
          `${controller.speed} units a second; the limit is ${LIMITS.speed}.`
        )
      }
      if (entity.body?.kind !== "dynamic") {
        check.error(
          "controller-without-body",
          where,
          "A controller moves a `dynamic` body. This entity has none, so nothing would move."
        )
      }
    }

    if (!entity.body && !entity.trigger && (entity.visuals ?? []).length === 0) {
      check.warn(
        "empty-entity",
        where,
        `\`${entity.id}\` has no shape, no body and no trigger, so it does nothing.`
      )
    }

    const visuals = (entity.visuals ?? []) as Visual[]
    visualCount += visuals.length
    check.unique(
      visuals.map((v) => String(v?.id)),
      `${where}.visuals`,
      `shapes on \`${entity.id}\``
    )
    visuals.forEach((visual, vi) => validateVisual(check, visual, `${where}.visuals[${vi}]`))
  })

  if (visualCount > LIMITS.visuals) {
    check.error(
      "too-many-visuals",
      "entities",
      `${visualCount} shapes in all; the limit is ${LIMITS.visuals}.`
    )
  }

  if (dynamic === 0) {
    check.error(
      "no-dynamic-body",
      "entities",
      "Nothing in this game can move. One entity needs `body: { kind: dynamic }` and a controller."
    )
  } else if (dynamic > 1) {
    check.error(
      "several-dynamic-bodies",
      "entities",
      `${dynamic} entities have a dynamic body. 0.1.0 moves one, and collision between two moving things is not implemented - so it refuses rather than moving whichever came first.`
    )
  }

  const playerId = settings?.player_id
  const player = playerId ? byId.get(playerId) : undefined
  if (playerId === undefined) {
    check.error("no-player", "settings.player_id", "`player_id` names the entity the player moves.")
  } else if (!player) {
    check.error(
      "unknown-player",
      "settings.player_id",
      `No entity is called \`${playerId}\`.`
    )
  } else if (player.body?.kind !== "dynamic") {
    check.error(
      "player-not-dynamic",
      "settings.player_id",
      `\`${playerId}\` is the player but has no dynamic body, so the keys would do nothing.`
    )
  }

  /* -- Where the player starts ----------------------------------------- */

  if (player?.body && world && Array.isArray(player.position)) {
    const [bx, by, bw, bh] = player.body.bounds
    const box = boxOf(
      toMilli(player.position[0] + bx),
      toMilli(player.position[1] + by),
      toMilli(bw),
      toMilli(bh)
    )
    if (
      box.left < 0 ||
      box.top < 0 ||
      box.right > toMilli(world.width) ||
      box.bottom > toMilli(world.height)
    ) {
      check.error(
        "player-outside-world",
        "settings.player_id",
        `\`${player.id}\` starts partly outside the ${world.width}×${world.height} world.`
      )
    }
    for (const other of entities) {
      if (other === player || other.body?.kind !== "solid" || other.hidden) continue
      if (!Array.isArray(other.position)) continue
      const [ox, oy, ow, oh] = other.body.bounds
      const solid = boxOf(
        toMilli(other.position[0] + ox),
        toMilli(other.position[1] + oy),
        toMilli(ow),
        toMilli(oh)
      )
      if (overlaps(box, solid)) {
        check.error(
          "player-inside-solid",
          "settings.player_id",
          `\`${player.id}\` starts inside \`${other.id}\`. A body that begins overlapping a wall has no direction to be pushed out in, so this is refused rather than guessed at.`
        )
      }
    }
  }

  /* -- Dialogs --------------------------------------------------------- */

  const dialogs = (document.dialogs ?? []) as GameDocument["dialogs"]
  const dialogList = Array.isArray(dialogs) ? dialogs : []
  if (dialogList.length > LIMITS.dialogs) {
    check.error(
      "too-many-dialogs",
      "dialogs",
      `${dialogList.length} dialogs; the limit is ${LIMITS.dialogs}.`
    )
  }
  check.unique(dialogList.map((d) => String(d?.id)), "dialogs", "dialogs")

  const optionsOf = new Map<string, Set<string>>()
  dialogList.forEach((dialog, index) => {
    const where = `dialogs[${index}]`
    if (!dialog || typeof dialog !== "object") {
      check.error("bad-dialog", where, "A dialog is a mapping.")
      return
    }
    check.id(dialog.id, `${where}.id`, "A dialog")
    if (typeof dialog.prompt !== "string" || dialog.prompt.length === 0) {
      check.error("no-prompt", `${where}.prompt`, "A dialog needs a prompt to show.")
    } else if (dialog.prompt.length > LIMITS.stringLength) {
      check.error(
        "string-too-long",
        `${where}.prompt`,
        `${dialog.prompt.length} characters; the limit is ${LIMITS.stringLength}.`
      )
    }
    const options = Array.isArray(dialog.options) ? dialog.options : []
    if (options.length === 0) {
      check.error("no-options", `${where}.options`, "A dialog with no options cannot be answered.")
    }
    if (options.length > LIMITS.options) {
      check.error(
        "too-many-options",
        `${where}.options`,
        `${options.length} options; the limit is ${LIMITS.options}.`
      )
    }
    check.unique(options.map((o) => String(o?.id)), `${where}.options`, `options on \`${dialog.id}\``)
    const ids = new Set<string>()
    options.forEach((option, oi) => {
      if (!option || typeof option !== "object") {
        check.error("bad-option", `${where}.options[${oi}]`, "An option is `{ id, label }`.")
        return
      }
      check.id(option.id, `${where}.options[${oi}].id`, "An option")
      if (typeof option.label !== "string" || option.label.length === 0) {
        check.error("no-label", `${where}.options[${oi}].label`, "An option needs a label.")
      }
      ids.add(String(option.id))
    })
    optionsOf.set(String(dialog.id), ids)
  })

  /* -- Rules ----------------------------------------------------------- */

  const rules = Array.isArray(document.rules) ? document.rules : []
  if (rules.length > LIMITS.rules) {
    check.error("too-many-rules", "rules", `${rules.length} rules; the limit is ${LIMITS.rules}.`)
  }
  check.unique(rules.map((r) => String(r?.id)), "rules", "rules")

  const openedDialogs = new Set<string>()
  const answered = new Set<string>()
  /**
   * A variable the host puts on screen is read, even though no rule reads it.
   *
   * Without this, every game with a score got a warning saying its score
   * changes nothing - which is both false and the kind of noise that teaches
   * people to stop reading warnings.
   */
  const readVars = new Set<string>(meta?.status_variables ?? [])
  const writtenVars = new Set<string>()
  const triggeredIds = new Set<string>()
  let finishes = 0

  rules.forEach((rule, index) => {
    const where = `rules[${index}]`
    if (!rule || typeof rule !== "object") {
      check.error("bad-rule", where, "A rule is a mapping.")
      return
    }
    check.id(rule.id, `${where}.id`, "A rule")

    const on = rule.on
    if (!on || typeof on !== "object" || typeof (on as { event?: unknown }).event !== "string") {
      check.error("no-event", `${where}.on`, "A rule needs `on: { event: ... }`.")
    } else {
      const name = (on as { event: string }).event
      if (!runs(EVENT_CAPABILITIES, name)) {
        const note = shortfall(EVENT_CAPABILITIES, name)
        check.error(
          "unsupported-event",
          `${where}.on.event`,
          note ??
            `\`${name}\` is not an event. This runtime fires: ${namesOf(EVENT_CAPABILITIES).join(", ")}.`
        )
      } else if (name === "trigger_enter" || name === "trigger_exit") {
        const triggerId = (on as { trigger_id?: unknown }).trigger_id
        if (typeof triggerId !== "string") {
          check.error("no-trigger-id", `${where}.on.trigger_id`, `\`${name}\` needs a trigger_id.`)
        } else {
          triggeredIds.add(triggerId)
          const target = byId.get(triggerId)
          if (!target) {
            check.error("unknown-trigger", `${where}.on.trigger_id`, `No entity is called \`${triggerId}\`.`)
          } else if (!target.trigger) {
            check.error(
              "not-a-trigger",
              `${where}.on.trigger_id`,
              `\`${triggerId}\` has no \`trigger\`, so entering it is something that never happens.`
            )
          }
        }
        const who = (on as { entity_id?: unknown }).entity_id
        if (who !== undefined && !byId.has(String(who))) {
          check.error("unknown-entity", `${where}.on.entity_id`, `No entity is called \`${who}\`.`)
        }
      } else if (name === "choice") {
        const dialogId = String((on as { dialog_id?: unknown }).dialog_id)
        const optionId = String((on as { option_id?: unknown }).option_id)
        const options = optionsOf.get(dialogId)
        if (!options) {
          check.error("unknown-dialog", `${where}.on.dialog_id`, `No dialog is called \`${dialogId}\`.`)
        } else if (!options.has(optionId)) {
          check.error(
            "unknown-option",
            `${where}.on.option_id`,
            `\`${dialogId}\` has no option \`${optionId}\`.`
          )
        } else {
          answered.add(`${dialogId}:${optionId}`)
        }
      }
    }

    const predicates = [...(rule.when?.all ?? []), ...(rule.when?.any ?? [])]
    if (predicates.length > LIMITS.predicatesPerRule) {
      check.error(
        "too-many-predicates",
        `${where}.when`,
        `${predicates.length} conditions; the limit per rule is ${LIMITS.predicatesPerRule}.`
      )
    }
    predicates.forEach((predicate, pi) => {
      const pw = `${where}.when[${pi}]`
      if (!predicate || typeof predicate !== "object") {
        check.error("bad-predicate", pw, "A condition is `{ var, op, value }`.")
        return
      }
      const spec = variables[predicate.var]
      if (!spec) {
        check.error("unknown-variable", `${pw}.var`, `No variable is called \`${predicate.var}\`.`)
        return
      }
      readVars.add(predicate.var)
      if (!runs(COMPARISON_CAPABILITIES, predicate.op)) {
        check.error(
          "unsupported-comparison",
          `${pw}.op`,
          `\`${predicate.op}\` is not a comparison. Available: eq, ne, lt, lte, gt, gte.`
        )
      }
      if (typeOfValue(predicate.value) !== spec.type) {
        check.error(
          "type-mismatch",
          `${pw}.value`,
          `\`${predicate.var}\` is ${spec.type}; this compares it against ${typeOfValue(predicate.value)}. Nothing is coerced.`
        )
      }
      const ordering = ["lt", "lte", "gt", "gte"]
      if (ordering.includes(predicate.op) && spec.type !== "integer") {
        check.error(
          "unordered-type",
          `${pw}.op`,
          `\`${predicate.op}\` orders numbers, and \`${predicate.var}\` is ${spec.type}.`
        )
      }
    })

    const effects = Array.isArray(rule.do) ? rule.do : []
    if (effects.length === 0) {
      check.warn("rule-does-nothing", `${where}.do`, `\`${rule.id}\` matches and then does nothing.`)
    }
    if (effects.length > LIMITS.effectsPerRule) {
      check.error(
        "too-many-effects",
        `${where}.do`,
        `${effects.length} effects; the limit per rule is ${LIMITS.effectsPerRule}.`
      )
    }
    effects.forEach((effect, ei) => {
      const ew = `${where}.do[${ei}]`
      if (!effect || typeof effect !== "object" || typeof effect.type !== "string") {
        check.error("bad-effect", ew, "An effect is `{ type: ... }`.")
        return
      }
      if (!runs(EFFECT_CAPABILITIES, effect.type)) {
        const note = shortfall(EFFECT_CAPABILITIES, effect.type)
        check.error(
          "unsupported-effect",
          `${ew}.type`,
          note ??
            `\`${effect.type}\` is not an effect. This runtime does: ${namesOf(EFFECT_CAPABILITIES).join(", ")}.`
        )
        return
      }
      switch (effect.type) {
        case "set":
        case "add": {
          const spec = variables[effect.var]
          if (!spec) {
            check.error("unknown-variable", `${ew}.var`, `No variable is called \`${effect.var}\`.`)
            break
          }
          writtenVars.add(effect.var)
          if (effect.type === "add") {
            if (spec.type !== "integer") {
              check.error("cannot-add", `${ew}.var`, `\`${effect.var}\` is ${spec.type}; only integers add.`)
            }
            if (!Number.isSafeInteger(effect.value)) {
              check.error("not-an-integer", `${ew}.value`, `${effect.value} is not a whole number.`)
            }
          } else if (typeOfValue(effect.value) !== spec.type) {
            check.error(
              "type-mismatch",
              `${ew}.value`,
              `\`${effect.var}\` is ${spec.type}; this sets it to ${typeOfValue(effect.value)}.`
            )
          }
          break
        }
        case "open_dialog": {
          if (!optionsOf.has(effect.dialog_id)) {
            check.error("unknown-dialog", `${ew}.dialog_id`, `No dialog is called \`${effect.dialog_id}\`.`)
          } else {
            openedDialogs.add(effect.dialog_id)
          }
          break
        }
        case "show":
        case "hide": {
          if (!byId.has(effect.entity_id)) {
            check.error("unknown-entity", `${ew}.entity_id`, `No entity is called \`${effect.entity_id}\`.`)
          }
          break
        }
        case "feedback": {
          if (typeof effect.message !== "string" || effect.message.length === 0) {
            check.error("no-message", `${ew}.message`, "Feedback with no message says nothing.")
          } else if (effect.message.length > LIMITS.stringLength) {
            check.error("string-too-long", `${ew}.message`, `The limit is ${LIMITS.stringLength} characters.`)
          }
          break
        }
        case "finish": {
          if (effect.outcome !== "won" && effect.outcome !== "lost") {
            check.error("bad-outcome", `${ew}.outcome`, "An outcome is `won` or `lost`.")
          }
          finishes += 1
          break
        }
      }
    })
  })

  /* -- Can this be played at all? -------------------------------------- */

  if (finishes === 0) {
    check.error(
      "no-finish",
      "rules",
      "No rule ever finishes this game, so it cannot be completed. Every other check here can pass while this is true, which is why it is checked."
    )
  }

  for (const dialog of dialogList) {
    const id = String(dialog?.id)
    if (!openedDialogs.has(id)) {
      check.warn("dialog-never-opens", "dialogs", `Nothing opens \`${id}\`, so the player never sees it.`)
    }
    for (const option of dialog?.options ?? []) {
      if (!answered.has(`${id}:${option?.id}`)) {
        check.warn(
          "option-unanswered",
          "dialogs",
          `\`${id}\` offers \`${option?.id}\` and no rule responds to it, so picking it does nothing.`
        )
      }
    }
  }

  for (const entity of entities) {
    if (entity?.trigger && !triggeredIds.has(String(entity.id))) {
      check.warn(
        "trigger-unused",
        "entities",
        `\`${entity.id}\` has a trigger and no rule listens for it.`
      )
    }
  }

  for (const name of names) {
    if (!readVars.has(name) && !writtenVars.has(name)) {
      check.warn("variable-unused", `variables.${name}`, `Nothing reads or writes \`${name}\`.`)
    } else if (!readVars.has(name)) {
      check.warn(
        "variable-never-read",
        `variables.${name}`,
        `\`${name}\` is written and never read, so it changes nothing. A score the host shows is the usual reason, which is fine.`
      )
    }
  }

  return {
    valid: !check.findings.some((f) => f.severity === "error"),
    findings: check.findings,
  }
}

/** One shape, in coordinates local to its entity. */
function validateVisual(check: Checker, visual: Visual, where: string): void {
  if (!visual || typeof visual !== "object") {
    check.error("bad-visual", where, "A shape is a mapping.")
    return
  }
  check.id(visual.id, `${where}.id`, "A shape")

  if (!runs(VISUAL_CAPABILITIES, visual.kind)) {
    const note = shortfall(VISUAL_CAPABILITIES, visual.kind)
    check.error(
      "unsupported-visual",
      `${where}.kind`,
      note ??
        `\`${visual.kind}\` is not a shape this adapter draws. Available: ${namesOf(VISUAL_CAPABILITIES).filter((n) => runs(VISUAL_CAPABILITIES, n)).join(", ")}.`
    )
    return
  }

  for (const key of Object.keys(visual.style ?? {})) {
    if (!runs(STYLE_CAPABILITIES, key)) {
      const note = shortfall(STYLE_CAPABILITIES, key)
      check.warn(
        "unsupported-style",
        `${where}.style.${key}`,
        note ?? `The renderer ignores \`${key}\`. It honours: ${namesOf(STYLE_CAPABILITIES).join(", ")}.`
      )
    }
  }

  if (visual.kind === "text") {
    if (typeof visual.label !== "string" || visual.label.length === 0) {
      check.error("no-text", `${where}.label`, "A text shape draws its `label`, and this has none.")
    } else if (visual.label.length > LIMITS.stringLength) {
      check.error("string-too-long", `${where}.label`, `The limit is ${LIMITS.stringLength} characters.`)
    }
  }

  if (visual.kind === "circle" && !check.finite(visual.radius)) {
    check.error("no-radius", `${where}.radius`, "A circle needs a radius in world units.")
  }

  const geometry = visual.geometry
  if (!geometry || typeof geometry !== "object") {
    check.error("no-geometry", `${where}.geometry`, "A shape needs geometry saying where it is.")
    return
  }

  const expected =
    visual.kind === "polygon" ? "Polygon" : visual.kind === "line" ? "LineString" : "Point"
  if (geometry.type !== expected) {
    check.error(
      "wrong-geometry",
      `${where}.geometry.type`,
      `A ${visual.kind} is drawn from a ${expected}; this says ${JSON.stringify(geometry.type)}.`
    )
    return
  }

  const coordinates = geometry.coordinates
  const point = (value: unknown, pw: string): boolean => {
    if (
      !Array.isArray(value) ||
      value.length < 2 ||
      !check.finite(value[0]) ||
      !check.finite(value[1])
    ) {
      check.error("bad-coordinate", pw, "A coordinate is `[x, y]` in world units, both finite.")
      return false
    }
    return true
  }

  if (expected === "Point") {
    point(coordinates, `${where}.geometry.coordinates`)
    return
  }

  if (expected === "LineString") {
    if (!Array.isArray(coordinates) || coordinates.length < 2) {
      check.error("short-line", `${where}.geometry.coordinates`, "A line needs at least two points.")
      return
    }
    if (coordinates.length > LIMITS.ringVertices) {
      check.error(
        "line-too-long",
        `${where}.geometry.coordinates`,
        `${coordinates.length} points; the limit is ${LIMITS.ringVertices}.`
      )
    }
    coordinates.forEach((c, i) => point(c, `${where}.geometry.coordinates[${i}]`))
    return
  }

  // Polygon: an array of rings, each closed.
  if (!Array.isArray(coordinates) || coordinates.length === 0) {
    check.error(
      "bad-polygon",
      `${where}.geometry.coordinates`,
      "A polygon is an array of rings - `[[[x, y], ...]]`, not `[[x, y], ...]`. One ring given as a bare list of points is the commonest way to lose a shape."
    )
    return
  }
  coordinates.forEach((ring, ri) => {
    const rw = `${where}.geometry.coordinates[${ri}]`
    if (!Array.isArray(ring) || ring.length < 4) {
      check.error("short-ring", rw, "A ring needs at least four points, the last repeating the first.")
      return
    }
    if (ring.length > LIMITS.ringVertices) {
      check.error("ring-too-long", rw, `${ring.length} points; the limit is ${LIMITS.ringVertices}.`)
      return
    }
    let ok = true
    ring.forEach((c, ci) => {
      if (!point(c, `${rw}[${ci}]`)) ok = false
    })
    if (!ok) return
    const first = ring[0] as number[]
    const last = ring[ring.length - 1] as number[]
    if (first[0] !== last[0] || first[1] !== last[1]) {
      check.error(
        "open-ring",
        rw,
        `This ring starts at [${first[0]}, ${first[1]}] and ends at [${last[0]}, ${last[1]}]. Repeat the first point at the end to close it.`
      )
    }
  })
}
