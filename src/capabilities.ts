/**
 * What this runtime actually runs.
 *
 * WHY THIS EXISTS, AND WHY IT EXISTS ON DAY ONE. Motion learned this the
 * expensive way. `kind: "image"` was declared in the format, listed among the
 * renderer's valid kinds under a comment claiming it drew them, and nothing
 * drew it: a document using it parsed, validated, linted clean and rendered
 * nothing. Separately, `style.dash` was accepted by the schema and ignored by
 * the renderer for four minor versions. Both faults are the same fault - a
 * vocabulary the document is allowed to use and the code does not honour -
 * and neither was caught by a type, because a type says what is well-formed,
 * not what is wired up.
 *
 * It cost real work downstream. Stories were written against vocabulary that
 * did not draw, by models and by people, and the only symptom was a picture
 * missing something nobody could name. The fix was this registry plus an
 * authoring brief generated from it, and after that the problem stopped.
 *
 * A game runtime has exactly the same exposure and a worse version of it: a
 * rule that silently does nothing is not a missing shape, it is a game that
 * cannot be completed. So the registry is here from the first commit rather
 * than added after the first bug, and `docs/AUTHORING.md` and the AI brief
 * are both generated from it, so a hand-written copy cannot go stale because
 * there is no hand-written copy.
 *
 * KEEPING IT HONEST. `run: false` is not a to-do list that may quietly rot.
 * `scripts/check-capabilities.mts` asserts that every `run: true` entry is
 * reachable by the interpreter and every `run: false` one is not, so this
 * file cannot drift from the runtime in either direction without a check
 * going red.
 */

export interface Capability {
  name: string
  /** Does this version actually do it? */
  run: boolean
  /** Said to the author when it is declared but not run. */
  note?: string
}

const yes = (name: string): Capability => ({ name, run: true })
const not = (name: string, note: string): Capability => ({ name, run: false, note })

/** Events a rule may listen for. */
export const EVENT_CAPABILITIES: Capability[] = [
  yes("start"),
  yes("trigger_enter"),
  yes("trigger_exit"),
  yes("choice"),
  not(
    "tick",
    "This runtime fires no per-tick rule. A rule that should run continuously has no event to hang off in 0.1.0; drive it from a trigger instead."
  ),
  not(
    "collide",
    "Running into a solid emits no event. Put a trigger over the obstacle to notice the player arriving at it."
  ),
]

/** Comparisons a predicate may use. */
export const COMPARISON_CAPABILITIES: Capability[] = [
  yes("eq"),
  yes("ne"),
  yes("lt"),
  yes("lte"),
  yes("gt"),
  yes("gte"),
]

/** What an effect may do. */
export const EFFECT_CAPABILITIES: Capability[] = [
  yes("set"),
  yes("add"),
  yes("open_dialog"),
  yes("close_dialog"),
  yes("feedback"),
  yes("show"),
  yes("hide"),
  yes("finish"),
  not(
    "move",
    "Nothing but the player controller moves an entity in 0.1.0. A thing that should travel is a visual change, which this runtime does not animate; show and hide two entities instead."
  ),
  not(
    "play_sound",
    "This runtime is silent. There is no audio path, and a document asking for one is not told it was ignored anywhere but here."
  ),
]

/** Variable types a document may declare. */
export const VARIABLE_CAPABILITIES: Capability[] = [
  yes("integer"),
  yes("boolean"),
  yes("string"),
  not(
    "number",
    "Fractional variables are refused on purpose: the simulation stores whole numbers so that two runs of the same input agree. Scale the value and use an integer."
  ),
  not("list", "There is no collection type. Use one variable per thing you are counting."),
]

/**
 * Entity components.
 *
 * `body.kind: dynamic` is the controllable one, and in 0.1.0 exactly one
 * entity may have it. Several moving things need collision between moving
 * things, which this does not do - and a runtime that accepted two and moved
 * one would be worse than one that refuses.
 */
export const COMPONENT_CAPABILITIES: Capability[] = [
  yes("body.solid"),
  yes("body.dynamic"),
  yes("trigger"),
  yes("controller.top_down"),
  yes("hidden"),
  not(
    "body.kinematic",
    "There are no moving obstacles. Only the single dynamic body moves, and only the player drives it."
  ),
  not(
    "controller.platformer",
    "There is no gravity and no jumping. The only controller is top-down, eight directions, constant speed."
  ),
]

/**
 * Visual kinds, as this adapter hands them to Motion.
 *
 * This is a subset of what Motion draws, not a contradiction of it. Motion
 * draws charts and actors; the adapter does not emit them, because an entity's
 * visual is a static shape in local coordinates and those two read fields off
 * a document this runtime never builds. `image` is absent from both.
 */
export const VISUAL_CAPABILITIES: Capability[] = [
  yes("polygon"),
  yes("line"),
  yes("text"),
  yes("circle"),
  yes("marker"),
  not(
    "image",
    "Neither this runtime nor the renderer under it draws a picture. The whole visual vocabulary is vector."
  ),
  not(
    "chart",
    "A chart reads a data series off a GeoStory annotation, which an entity visual is not. Draw the bars as polygons if a game needs them."
  ),
  not(
    "actor",
    "Motion's figure drawing is posed from fields the adapter does not emit. A character here is whatever polygons you give it."
  ),
]

/**
 * Style keys, as honoured by the renderer this version depends on.
 *
 * Taken from Motion 0.8.0, where `dash` draws. Against 0.7.0 it did not, and
 * a document using it came out solid with nothing said. The dependency range
 * is `^0.8.0` for that reason.
 */
export const STYLE_CAPABILITIES: Capability[] = [
  yes("color"),
  yes("fill_color"),
  yes("fill_opacity"),
  yes("weight"),
  yes("dash"),
]

export interface Registry {
  /** The runtime version this registry describes. */
  version: string
  /** The renderer version it was checked against. */
  renderer: string
  events: Capability[]
  comparisons: Capability[]
  effects: Capability[]
  variables: Capability[]
  components: Capability[]
  visuals: Capability[]
  style: Capability[]
}

/**
 * Read from package.json, not written here.
 *
 * Motion's registry said 0.6.1 while the package said 0.7.0 and shipped that
 * way - the one file whose entire purpose is refusing to drift had drifted
 * from its own version number. A hand-kept copy of a fact recorded elsewhere
 * is a copy that will be wrong eventually.
 */
function read(path: string): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return String(require(path).version)
  } catch {
    return "unknown"
  }
}

export const CAPABILITIES: Registry = {
  version: read("../package.json"),
  renderer: read("@openverb/motion/package.json"),
  events: EVENT_CAPABILITIES,
  comparisons: COMPARISON_CAPABILITIES,
  effects: EFFECT_CAPABILITIES,
  variables: VARIABLE_CAPABILITIES,
  components: COMPONENT_CAPABILITIES,
  visuals: VISUAL_CAPABILITIES,
  style: STYLE_CAPABILITIES,
}

const lookup = (list: Capability[], name: unknown): Capability | undefined =>
  list.find((entry) => entry.name === String(name))

/** Is this name run by this version? Unknown names are not. */
export function runs(list: Capability[], name: unknown): boolean {
  return lookup(list, name)?.run === true
}

/** The note for a declared-but-unrun name, or null when it is fine. */
export function shortfall(list: Capability[], name: unknown): string | null {
  const entry = lookup(list, name)
  if (!entry) return null // unknown is a different complaint, with its own rule
  return entry.run ? null : (entry.note ?? "This runtime does not do it.")
}

/** Every name in a vocabulary, run or not. */
export const namesOf = (list: Capability[]): string[] => list.map((e) => e.name)

/** Only the ones that work, which is what an authoring tool should emit. */
export const workingNames = (list: Capability[]): string[] =>
  list.filter((e) => e.run).map((e) => e.name)
