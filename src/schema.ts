/**
 * What a game document says.
 *
 * A game is a .ov document with `profile: game`. It is not a GeoStory and it
 * is not read by the GeoStory parser - that schema pins `profile` to the
 * constant `geostory`, so a game document fails it, which is correct. The two
 * profiles share the container, the YAML, the `name`/`version`/`attribution`
 * convention and the renderer. They do not share a schema.
 *
 * THE RULE THIS FILE EXISTS TO ENFORCE: the document is the game. Geometry,
 * rules, prompts, scoring and progression live here. A host reads them and
 * runs them; it does not know which terminal is the right one, what the score
 * should be, or when the game is over. If any of that leaked into the host,
 * the second fixture would not run, and the second fixture is the proof.
 *
 * Coordinates are logical world units, +x right, +y down, origin top-left.
 * Not degrees. Not percentages. The Motion adapter converts to percentages
 * at the boundary; nothing in a document ever mentions a percentage.
 */

/** `[offsetX, offsetY, width, height]`, relative to the entity's anchor. */
export type Bounds = [number, number, number, number]

export interface GameMeta {
  title: string
  description?: string
  author?: string
  /** Told to the player before they start. Read by the host, not the rules. */
  instructions?: string
  /**
   * Variables worth putting on screen, in the order to show them.
   *
   * A generic host has no way to know that `score` is interesting and `stage`
   * is bookkeeping, and guessing by name would be the host knowing something
   * about a particular game - which is the one thing it must not do. So the
   * document says. Omitted, a host shows all of them or none; neither is
   * wrong, and neither is the document's problem.
   */
  status_variables?: string[]
}

export interface GameWorld {
  width: number
  height: number
  /** The page under everything. A document that omits it gets the theme's. */
  background?: string
}

export interface GameSettings {
  /** Fixed at 60 for 0.1.0. Any other value is refused, not rounded. */
  tick_rate?: number
  player_id: string
}

export type VariableType = "integer" | "boolean" | "string"

export interface VariableSpec {
  type: VariableType
  initial: number | boolean | string
  /** Integers only. An initial value outside them is an error, not a clamp. */
  min?: number
  max?: number
}

export type VariableValue = number | boolean | string

/** A shape drawn for an entity, in coordinates local to its anchor. */
export interface Visual {
  id: string
  kind: "polygon" | "line" | "text" | "circle" | "marker"
  geometry?: {
    type: string
    coordinates: unknown
  }
  /** Text content. Only a `text` visual draws one. */
  label?: string
  /** Motion's type scale: title, body, caption, emphasis. */
  emphasis?: string
  /** Circle radius, in logical units. */
  radius?: number
  style?: Record<string, unknown>
}

export interface BodySpec {
  kind: "solid" | "dynamic"
  bounds: Bounds
}

export interface TriggerSpec {
  bounds: Bounds
}

export interface ControllerSpec {
  kind: "top_down"
  /** Logical units per second. */
  speed: number
}

export interface Entity {
  id: string
  position: [number, number]
  /** Paint order, ascending. Equal z keeps declaration order. */
  z?: number
  /** Hidden entities are not drawn and their triggers do not fire. */
  hidden?: boolean
  body?: BodySpec
  trigger?: TriggerSpec
  controller?: ControllerSpec
  visuals?: Visual[]
}

export interface DialogOption {
  id: string
  label: string
}

export interface Dialog {
  id: string
  title?: string
  prompt: string
  options: DialogOption[]
}

export type EventSpec =
  | { event: "start" }
  | { event: "trigger_enter"; trigger_id: string; entity_id?: string }
  | { event: "trigger_exit"; trigger_id: string; entity_id?: string }
  | { event: "choice"; dialog_id: string; option_id: string }

export type Comparison = "eq" | "ne" | "lt" | "lte" | "gt" | "gte"

export interface Predicate {
  var: string
  op: Comparison
  value: VariableValue
}

/** `all` is a conjunction, `any` a disjunction. Both may be given. */
export interface Condition {
  all?: Predicate[]
  any?: Predicate[]
}

export type Effect =
  | { type: "set"; var: string; value: VariableValue }
  | { type: "add"; var: string; value: number }
  | { type: "open_dialog"; dialog_id: string }
  | { type: "close_dialog" }
  | { type: "feedback"; message: string }
  | { type: "show"; entity_id: string }
  | { type: "hide"; entity_id: string }
  | { type: "finish"; outcome: "won" | "lost"; message?: string }

export interface Rule {
  id: string
  on: EventSpec
  when?: Condition
  do: Effect[]
}

export interface GameDocument {
  name: string
  version: string
  profile: "game"
  game: GameMeta
  world: GameWorld
  settings: GameSettings
  variables?: Record<string, VariableSpec>
  entities: Entity[]
  dialogs?: Dialog[]
  rules?: Rule[]
  attribution?: string[]
  [key: string]: unknown
}

/** Fields a document must carry for anything here to read it. */
export const REQUIRED_TOP_LEVEL = [
  "name",
  "version",
  "profile",
  "game",
  "world",
  "settings",
  "entities",
] as const

/** The only tick rate 0.1.0 runs. */
export const TICK_RATE = 60

/** Caps, enforced at validation. Exceeding one is an error with a number. */
export const LIMITS = {
  sourceBytes: 512 * 1024,
  entities: 128,
  visuals: 512,
  ringVertices: 256,
  dialogs: 16,
  options: 8,
  rules: 256,
  predicatesPerRule: 16,
  effectsPerRule: 16,
  variables: 64,
  stringLength: 1024,
  worldUnits: 4096,
  speed: 4096,
} as const
