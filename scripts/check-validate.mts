/**
 * Every way a document is refused, and the rule that refuses it.
 *
 * Each case asserts the NAME of the diagnostic, not merely that something went
 * wrong. A validator that reports the right number of errors for the wrong
 * reasons passes a count and fails an author, who then reads a message about
 * geometry while the actual problem is a typo in an id.
 */

import { loadGame, parseGameDocument, validateGameDocument } from "../dist/index.js"
import * as yaml from "js-yaml"

let failures = 0
const check = (ok: boolean, what: string, detail = "") => {
  if (ok) console.log(`  ok   ${what}`)
  else {
    console.error(`  FAIL ${what}${detail ? ` — ${detail}` : ""}`)
    failures += 1
  }
}

const square = () => [[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]]

const player = () => ({
  id: "player",
  position: [0, 0],
  body: { kind: "dynamic", bounds: [0, 0, 20, 20] },
  controller: { kind: "top_down", speed: 120 },
  visuals: [{ id: "s", kind: "polygon", geometry: { type: "Polygon", coordinates: square() } }],
})

const base = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: "case",
  version: "1.0.0",
  profile: "game",
  game: { title: "Case" },
  world: { width: 960, height: 540 },
  settings: { player_id: "player" },
  entities: [player(), { id: "pad", position: [100, 0], trigger: { bounds: [0, 0, 80, 80] } }],
  rules: [{ id: "end", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "finish", outcome: "won" }] }],
  ...extra,
})

/** Diagnose a document given as an object, or as raw text. */
function rules(input: Record<string, unknown> | string): string[] {
  const text = typeof input === "string" ? input : yaml.dump(input)
  const parsed = parseGameDocument(text)
  if (!parsed.document) return parsed.findings.map((f) => f.rule)
  return validateGameDocument(parsed.document)
    .findings.filter((f) => f.severity === "error")
    .map((f) => f.rule)
}

const refuses = (what: string, rule: string, input: Record<string, unknown> | string) => {
  const found = rules(input)
  check(found.includes(rule), `${what} → ${rule}`, found.length ? found.join(", ") : "nothing reported")
}

const accepts = (what: string, input: Record<string, unknown> | string) => {
  const found = rules(input)
  check(found.length === 0, `${what} is accepted`, found.join(", "))
}

/* ─── The good case, so the rest means something ───────────────────────── */

console.log("the baseline")
accepts("a minimal game", base())

/* ─── Parsing and safety ───────────────────────────────────────────────── */

console.log("\nparsing and safety")
refuses("a GeoStory", "wrong-profile", "name: x\nversion: 1.0.0\nprofile: geostory\n")
check(
  parseGameDocument("name: x\nversion: 1.0.0\nprofile: geostory\n").findings[0].message.includes("GeoStory"),
  "and it is told it is a GeoStory, rather than given forty complaints"
)
refuses("no profile at all", "wrong-profile", "name: x\nversion: 1.0.0\n")
refuses("broken YAML", "unparseable", "name: [unclosed\n")
refuses("a top-level list", "not-a-document", "- one\n- two\n")
refuses("a duplicated key", "unparseable", "name: a\nname: b\nprofile: game\n")
refuses(
  "a YAML alias sharing one object",
  "unsafe-document",
  "profile: game\na: &x { k: 1 }\nb: *x\n"
)
refuses("a prototype key", "unsafe-document", 'profile: game\nx:\n  __proto__: { polluted: true }\n')
refuses("a custom tag", "unparseable", "profile: game\nx: !!js/function 'function(){}'\n")
refuses("a document over the size cap", "source-too-large", "profile: game\nx: " + "a".repeat(600 * 1024))

/* ─── Shape of the document ────────────────────────────────────────────── */

console.log("\nthe document")
refuses("no entities", "missing-field", { name: "x", version: "1", profile: "game", game: {}, world: { width: 960, height: 540 }, settings: { player_id: "p" } })
refuses("a 4:3 world", "not-sixteen-nine", base({ world: { width: 800, height: 600 } }))
refuses("a world larger than the cap", "world-too-large", base({ world: { width: 8000, height: 4500 } }))
refuses("a tick rate that is not 60", "bad-tick-rate", base({ settings: { player_id: "player", tick_rate: 30 } }))
accepts("a tick rate of exactly 60", base({ settings: { player_id: "player", tick_rate: 60 } }))

/* ─── Entities ─────────────────────────────────────────────────────────── */

console.log("\nentities")
refuses("two entities with one id", "duplicate-id", base({ entities: [player(), { ...player(), body: undefined, controller: undefined }] }))
refuses("a colon in an id", "bad-id", base({ entities: [{ ...player(), id: "a:b" }], settings: { player_id: "a:b" } }))
refuses("nothing that can move", "no-dynamic-body", base({ entities: [{ id: "player", position: [0, 0], visuals: [] }] }))
refuses(
  "two things that can move",
  "several-dynamic-bodies",
  base({ entities: [player(), { ...player(), id: "second" }] })
)
refuses("a player_id naming nothing", "unknown-player", base({ settings: { player_id: "ghost" } }))
refuses(
  "a controller with no dynamic body",
  "controller-without-body",
  base({
    entities: [player(), { id: "cart", position: [200, 0], controller: { kind: "top_down", speed: 90 } }],
  })
)
refuses(
  "a solid that is also a trigger",
  "body-and-trigger",
  base({
    entities: [
      player(),
      { id: "both", position: [200, 0], body: { kind: "solid", bounds: [0, 0, 20, 20] }, trigger: { bounds: [0, 0, 20, 20] } },
    ],
  })
)
refuses(
  "a player standing in a wall",
  "player-inside-solid",
  base({
    entities: [player(), { id: "wall", position: [0, 0], body: { kind: "solid", bounds: [0, 0, 40, 40] } }],
  })
)
refuses(
  "a player standing outside the world",
  "player-outside-world",
  base({ entities: [{ ...player(), position: [950, 0] }, { id: "pad", position: [100, 0], trigger: { bounds: [0, 0, 80, 80] } }] })
)
refuses("a body with no width", "bad-bounds", base({ entities: [{ ...player(), body: { kind: "dynamic", bounds: [0, 0, 0, 20] } }] }))
refuses(
  "a speed over the cap",
  "speed-too-high",
  base({ entities: [{ ...player(), controller: { kind: "top_down", speed: 99999 } }] })
)

/* ─── Geometry ─────────────────────────────────────────────────────────── */

console.log("\ngeometry")
const withShape = (visual: Record<string, unknown>) =>
  base({ entities: [{ ...player(), visuals: [visual] }, { id: "pad", position: [100, 0], trigger: { bounds: [0, 0, 80, 80] } }] })

refuses(
  "a polygon given as a bare list of points",
  "short-ring",
  withShape({ id: "v", kind: "polygon", geometry: { type: "Polygon", coordinates: [[0, 0], [20, 0], [20, 20], [0, 0]] } })
)
refuses(
  "a ring that does not close",
  "open-ring",
  withShape({ id: "v", kind: "polygon", geometry: { type: "Polygon", coordinates: [[[0, 0], [20, 0], [20, 20], [0, 20]]] } })
)
refuses(
  "a polygon declared as a Point",
  "wrong-geometry",
  withShape({ id: "v", kind: "polygon", geometry: { type: "Point", coordinates: [0, 0] } })
)
refuses(
  "a coordinate that is not a number",
  "bad-coordinate",
  withShape({ id: "v", kind: "line", geometry: { type: "LineString", coordinates: [[0, 0], ["x", 2]] } })
)
refuses(
  "an infinite coordinate",
  "bad-coordinate",
  withShape({ id: "v", kind: "line", geometry: { type: "LineString", coordinates: [[0, 0], [1e999, 2]] } })
)
refuses("a text shape with no words", "no-text", withShape({ id: "v", kind: "text", geometry: { type: "Point", coordinates: [0, 0] } }))
refuses("a circle with no radius", "no-radius", withShape({ id: "v", kind: "circle", geometry: { type: "Point", coordinates: [0, 0] } }))
refuses("a shape with no geometry", "no-geometry", withShape({ id: "v", kind: "polygon" }))
refuses(
  "a ring with too many points",
  "ring-too-long",
  withShape({
    id: "v",
    kind: "polygon",
    geometry: { type: "Polygon", coordinates: [Array.from({ length: 300 }, (_, i) => [i, i]).concat([[0, 0]])] },
  })
)

/* ─── Variables, conditions and effects ────────────────────────────────── */

console.log("\nvariables, conditions and effects")
refuses("a variable starting as the wrong type", "wrong-initial-type", base({ variables: { n: { type: "integer", initial: "five" } } }))
refuses("a variable starting outside its range", "initial-out-of-range", base({ variables: { n: { type: "integer", initial: 50, min: 0, max: 10 } } }))
refuses("min above max", "empty-range", base({ variables: { n: { type: "integer", initial: 0, min: 10, max: 0 } } }))
refuses("a fractional initial value", "not-an-integer", base({ variables: { n: { type: "integer", initial: 1.5 } } }))

const withRule = (rule: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  base({
    variables: { n: { type: "integer", initial: 0 }, flag: { type: "boolean", initial: false } },
    rules: [rule, { id: "end", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "finish", outcome: "won" }] }],
    ...extra,
  })

refuses("a condition on a variable that does not exist", "unknown-variable", withRule({ id: "r", on: { event: "start" }, when: { all: [{ var: "ghost", op: "eq", value: 1 }] }, do: [{ type: "feedback", message: "x" }] }))
refuses("comparing an integer against a string", "type-mismatch", withRule({ id: "r", on: { event: "start" }, when: { all: [{ var: "n", op: "eq", value: "one" }] }, do: [{ type: "feedback", message: "x" }] }))
refuses("ordering a boolean", "unordered-type", withRule({ id: "r", on: { event: "start" }, when: { all: [{ var: "flag", op: "gt", value: true }] }, do: [{ type: "feedback", message: "x" }] }))
refuses("adding to a boolean", "cannot-add", withRule({ id: "r", on: { event: "start" }, do: [{ type: "add", var: "flag", value: 1 }] }))
refuses("setting a variable to the wrong type", "type-mismatch", withRule({ id: "r", on: { event: "start" }, do: [{ type: "set", var: "n", value: true }] }))
refuses("opening a dialog that does not exist", "unknown-dialog", withRule({ id: "r", on: { event: "start" }, do: [{ type: "open_dialog", dialog_id: "ghost" }] }))
refuses("showing an entity that does not exist", "unknown-entity", withRule({ id: "r", on: { event: "start" }, do: [{ type: "show", entity_id: "ghost" }] }))
refuses("a trigger id naming nothing", "unknown-trigger", withRule({ id: "r", on: { event: "trigger_enter", trigger_id: "ghost" }, do: [{ type: "feedback", message: "x" }] }))
refuses(
  "a trigger id naming something with no trigger",
  "not-a-trigger",
  withRule(
    { id: "r", on: { event: "trigger_enter", trigger_id: "rock" }, do: [{ type: "feedback", message: "x" }] },
    { entities: [player(), { id: "pad", position: [100, 0], trigger: { bounds: [0, 0, 80, 80] } }, { id: "rock", position: [300, 0], visuals: [] }] }
  )
)
refuses(
  "an option that is not on the dialog",
  "unknown-option",
  withRule({ id: "r", on: { event: "choice", dialog_id: "d", option_id: "ghost" }, do: [{ type: "feedback", message: "x" }] }, {
    dialogs: [{ id: "d", prompt: "p", options: [{ id: "a", label: "A" }] }],
  })
)
refuses("a dialog with no options", "no-options", base({ dialogs: [{ id: "d", prompt: "p", options: [] }] }))
refuses("an outcome that is neither won nor lost", "bad-outcome", withRule({ id: "r", on: { event: "start" }, do: [{ type: "finish", outcome: "draw" }] }))

/* ─── The one that matters ─────────────────────────────────────────────── */

console.log("\nthe game itself")
refuses(
  "a game with no ending at all",
  "no-finish",
  base({ rules: [{ id: "r", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "feedback", message: "hello" }] }] })
)
refuses("a game with no rules whatsoever", "no-finish", base({ rules: [] }))

/* ─── Warnings do not stop a game ──────────────────────────────────────── */

console.log("\nwarnings")
{
  const document = base({
    variables: { unused: { type: "integer", initial: 0 } },
    dialogs: [{ id: "never", prompt: "p", options: [{ id: "a", label: "A" }] }],
  })
  const { runtime, findings } = loadGame(yaml.dump(document))
  const warned = findings.filter((f) => f.severity === "warn").map((f) => f.rule)
  check(runtime !== null, "a game with warnings still loads")
  check(warned.includes("variable-unused"), "an unused variable is warned about", warned.join(", "))
  check(warned.includes("dialog-never-opens"), "a dialog nothing opens is warned about", warned.join(", "))
  check(warned.includes("option-unanswered"), "an option no rule answers is warned about", warned.join(", "))
}
{
  const document = base({
    entities: [
      player(),
      { id: "pad", position: [100, 0], trigger: { bounds: [0, 0, 1, 80] } },
    ],
  })
  const warned = loadGame(yaml.dump(document)).findings.map((f) => f.rule)
  check(warned.includes("trigger-too-thin"), "a trigger thinner than one step is warned about", warned.join(", "))
}
{
  const document = base({
    entities: [
      player(),
      { id: "pad", position: [100, 0], trigger: { bounds: [0, 0, 80, 80] }, visuals: [{ id: "v", kind: "polygon", geometry: { type: "Polygon", coordinates: [[[0, 0], [2000, 0], [2000, 20], [0, 20], [0, 0]]] } }] },
    ],
  })
  const warned = loadGame(yaml.dump(document)).findings.map((f) => f.rule)
  check(warned.includes("shape-off-screen"), "a shape hanging off the frame is warned about", warned.join(", "))
}

console.log("")
if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log("Bad documents are refused, and told why.")
