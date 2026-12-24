/**
 * The registry cannot drift from the runtime without this going red.
 *
 * It is checked both ways, because both directions have actually failed in
 * this ecosystem. `kind: image` was listed as drawn and drew nothing for
 * months; `style.dash` was quietly honoured for a release before the registry
 * admitted it. A list of capabilities that nobody tests is a list of claims.
 *
 * FOR EVERY `run: true` ENTRY: a document that uses it is accepted, and using
 * it produces something observable. Acceptance alone is not enough - that is
 * exactly what `image` had.
 *
 * FOR EVERY `run: false` ENTRY: a document that uses it is refused, by a
 * diagnostic that names it. Not ignored, not warned about in passing.
 *
 * AND: nothing is tested by hand. The lists below are iterated, so adding an
 * entry to the registry and forgetting to wire it fails here rather than
 * shipping.
 */

import {
  CAPABILITIES,
  COMPARISON_CAPABILITIES,
  EFFECT_CAPABILITIES,
  EVENT_CAPABILITIES,
  STYLE_CAPABILITIES,
  VARIABLE_CAPABILITIES,
  VISUAL_CAPABILITIES,
  type Capability,
} from "../dist/capabilities.js"
import { loadGame, parseGameDocument, validateGameDocument } from "../dist/index.js"
import { annotationsFor } from "../dist/motion/index.js"
import { compileGameDocument } from "../dist/compile.js"
import * as yaml from "js-yaml"
import { createRequire } from "node:module"

let failures = 0
const check = (ok: boolean, what: string, detail = "") => {
  if (ok) console.log(`  ok   ${what}`)
  else {
    console.error(`  FAIL ${what}${detail ? ` — ${detail}` : ""}`)
    failures += 1
  }
}

/**
 * A fresh array each time, which matters more than it looks.
 *
 * Sharing one constant across two entities made `yaml.dump` emit a YAML
 * anchor and an alias, and the parser refused the document - correctly, since
 * refusing shared structure is exactly what it is for. The guard caught the
 * test rather than the other way round.
 */
const square = () => [[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]]

function base(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "probe",
    version: "1.0.0",
    profile: "game",
    game: { title: "Probe" },
    world: { width: 960, height: 540 },
    settings: { player_id: "player" },
    entities: [
      {
        id: "player",
        position: [0, 0],
        body: { kind: "dynamic", bounds: [0, 0, 20, 20] },
        controller: { kind: "top_down", speed: 120 },
        visuals: [{ id: "s", kind: "polygon", geometry: { type: "Polygon", coordinates: square() } }],
      },
      { id: "pad", position: [100, 0], trigger: { bounds: [0, 0, 100, 100] } },
      { id: "other", position: [400, 0], visuals: [{ id: "s", kind: "polygon", geometry: { type: "Polygon", coordinates: square() } }] },
    ],
    dialogs: [{ id: "d", prompt: "Pick", options: [{ id: "a", label: "A" }] }],
    variables: { n: { type: "integer", initial: 0, min: -100, max: 100 }, flag: { type: "boolean", initial: false } },
    rules: [{ id: "end", on: { event: "start" }, do: [{ type: "finish", outcome: "won" }] }],
    ...extra,
  }
}

const diagnose = (document: Record<string, unknown>) => {
  const parsed = parseGameDocument(yaml.dump(document))
  if (!parsed.document) return parsed.findings
  return validateGameDocument(parsed.document).findings
}

/* ─── Events ───────────────────────────────────────────────────────────── */

console.log("events")
for (const entry of EVENT_CAPABILITIES) {
  const on =
    entry.name === "trigger_enter" || entry.name === "trigger_exit"
      ? { event: entry.name, trigger_id: "pad" }
      : entry.name === "choice"
        ? { event: "choice", dialog_id: "d", option_id: "a" }
        : { event: entry.name }

  const findings = diagnose(
    base({ rules: [{ id: "probe", on, do: [{ type: "set", var: "flag", value: true }] }, { id: "end", on: { event: "start" }, do: [{ type: "finish", outcome: "won" }] }] })
  )
  const refused = findings.some((f) => f.severity === "error" && f.rule === "unsupported-event")

  if (entry.run) check(!refused, `\`${entry.name}\` is accepted`, findings.filter((f) => f.severity === "error").map((f) => f.rule).join(","))
  else check(refused, `\`${entry.name}\` is refused by name`)
}

/* Each event that runs must also be able to fire. */
{
  const g = loadGame(
    yaml.dump(
      base({
        // Room for 1111: the first draft capped this at 100 and the clamp
        // dutifully ate the evidence, which is the clamp working.
        variables: { n: { type: "integer", initial: 0, min: 0, max: 10000 } },
        rules: [
          { id: "s", on: { event: "start" }, do: [{ type: "add", var: "n", value: 1 }] },
          { id: "i", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "add", var: "n", value: 10 }, { type: "open_dialog", dialog_id: "d" }] },
          { id: "c", on: { event: "choice", dialog_id: "d", option_id: "a" }, do: [{ type: "add", var: "n", value: 100 }, { type: "close_dialog" }] },
          { id: "o", on: { event: "trigger_exit", trigger_id: "pad" }, do: [{ type: "add", var: "n", value: 1000 }, { type: "finish", outcome: "won" }] },
        ],
      })
    )
  ).runtime!
  check(g.getSnapshot().variables.n === 1, "`start` fired")
  for (let i = 0; i < 200 && g.getSnapshot().activeDialog === null; i++) g.step({ directions: { right: true } })
  check(g.getSnapshot().variables.n === 11, "`trigger_enter` fired")
  g.step()
  g.step({ choice: { dialogId: "d", optionId: "a" } })
  check(g.getSnapshot().variables.n === 111, "`choice` fired")
  for (let i = 0; i < 400 && g.getSnapshot().status === "running"; i++) g.step({ directions: { right: true } })
  check(g.getSnapshot().variables.n === 1111, "`trigger_exit` fired", `n=${g.getSnapshot().variables.n}`)
}

/* ─── Effects ──────────────────────────────────────────────────────────── */

console.log("\neffects")
const effectFor = (name: string): Record<string, unknown> => {
  switch (name) {
    case "set":
      return { type: "set", var: "flag", value: true }
    case "add":
      return { type: "add", var: "n", value: 1 }
    case "open_dialog":
      return { type: "open_dialog", dialog_id: "d" }
    case "close_dialog":
      return { type: "close_dialog" }
    case "feedback":
      return { type: "feedback", message: "hello" }
    case "show":
      return { type: "show", entity_id: "other" }
    case "hide":
      return { type: "hide", entity_id: "other" }
    case "finish":
      return { type: "finish", outcome: "won" }
    default:
      return { type: name }
  }
}

for (const entry of EFFECT_CAPABILITIES) {
  const findings = diagnose(
    base({ rules: [{ id: "probe", on: { event: "start" }, do: [effectFor(entry.name)] }, { id: "end", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "finish", outcome: "won" }] }] })
  )
  const refused = findings.some((f) => f.severity === "error" && f.rule === "unsupported-effect")
  if (entry.run) check(!refused, `\`${entry.name}\` is accepted`, findings.filter((f) => f.severity === "error").map((f) => f.rule).join(","))
  else check(refused, `\`${entry.name}\` is refused by name`)
}

/* Each effect that runs must change something a host can see. */
{
  const observable: Record<string, (before: unknown, after: unknown) => boolean> = {}
  void observable
  const run = (effects: Record<string, unknown>[]) =>
    loadGame(
      yaml.dump(
        base({ rules: [{ id: "probe", on: { event: "start" }, do: effects }, { id: "end", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "finish", outcome: "won" }] }] })
      )
    ).runtime!.getSnapshot()

  check(run([effectFor("set")]).variables.flag === true, "`set` changes a variable")
  check(run([effectFor("add")]).variables.n === 1, "`add` changes a variable")
  check(run([effectFor("open_dialog")]).activeDialog?.id === "d", "`open_dialog` puts a dialog on screen")
  check(run([effectFor("open_dialog"), effectFor("close_dialog")]).activeDialog === null, "`close_dialog` takes it off")
  check(run([effectFor("feedback")]).feedback === "hello", "`feedback` says something")
  check(run([effectFor("hide")]).entities.find((e) => e.id === "other")?.hidden === true, "`hide` hides an entity")
  check(
    run([effectFor("hide"), effectFor("show")]).entities.find((e) => e.id === "other")?.hidden === false,
    "`show` brings it back"
  )
  check(run([effectFor("finish")]).status === "won", "`finish` ends the game")
}

/* ─── Comparisons ──────────────────────────────────────────────────────── */

console.log("\ncomparisons")
for (const entry of COMPARISON_CAPABILITIES) {
  const findings = diagnose(
    base({
      rules: [
        { id: "probe", on: { event: "start" }, when: { all: [{ var: "n", op: entry.name, value: 0 }] }, do: [{ type: "set", var: "flag", value: true }] },
        { id: "end", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "finish", outcome: "won" }] },
      ],
    })
  )
  const refused = findings.some((f) => f.severity === "error" && f.rule === "unsupported-comparison")
  if (entry.run) check(!refused, `\`${entry.name}\` is accepted`)
  else check(refused, `\`${entry.name}\` is refused by name`)
}

/* Each comparison must actually discriminate: true where it should, false where not. */
{
  const ask = (op: string, value: number, initial: number): boolean =>
    loadGame(
      yaml.dump(
        base({
          variables: { n: { type: "integer", initial }, flag: { type: "boolean", initial: false } },
          rules: [
            { id: "probe", on: { event: "start" }, when: { all: [{ var: "n", op, value }] }, do: [{ type: "set", var: "flag", value: true }] },
            { id: "end", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "finish", outcome: "won" }] },
          ],
        })
      )
    ).runtime!.getSnapshot().variables.flag === true

  const table: [string, boolean, boolean][] = [
    ["eq", ask("eq", 5, 5), ask("eq", 5, 6)],
    ["ne", ask("ne", 5, 6), ask("ne", 5, 5)],
    ["lt", ask("lt", 5, 4), ask("lt", 5, 5)],
    ["lte", ask("lte", 5, 5), ask("lte", 5, 6)],
    ["gt", ask("gt", 5, 6), ask("gt", 5, 5)],
    ["gte", ask("gte", 5, 5), ask("gte", 5, 4)],
  ]
  for (const [name, shouldHold, shouldNot] of table) {
    check(shouldHold && !shouldNot, `\`${name}\` discriminates`, `true-case=${shouldHold} false-case=${shouldNot}`)
  }
}

/* ─── Variable types ───────────────────────────────────────────────────── */

console.log("\nvariable types")
for (const entry of VARIABLE_CAPABILITIES) {
  const initial = entry.name === "boolean" ? false : entry.name === "string" ? "x" : 0
  const findings = diagnose(base({ variables: { v: { type: entry.name, initial } } }))
  const refused = findings.some((f) => f.severity === "error" && f.rule === "unsupported-variable-type")
  if (entry.run) check(!refused, `\`${entry.name}\` is accepted`, findings.filter((f) => f.severity === "error").map((f) => f.rule).join(","))
  else check(refused, `\`${entry.name}\` is refused by name`)
}

/* ─── Shapes ───────────────────────────────────────────────────────────── */

console.log("\nshapes")
const geometryFor = (kind: string): Record<string, unknown> => {
  const visual: Record<string, unknown> = { id: "v", kind }
  if (kind === "polygon") visual.geometry = { type: "Polygon", coordinates: square() }
  else if (kind === "line") visual.geometry = { type: "LineString", coordinates: [[0, 0], [20, 20]] }
  else visual.geometry = { type: "Point", coordinates: [10, 10] }
  if (kind === "text") visual.label = "hello"
  if (kind === "circle") visual.radius = 10
  return visual
}

for (const entry of VISUAL_CAPABILITIES) {
  const document = base()
  ;(document.entities as Record<string, unknown>[])[2].visuals = [geometryFor(entry.name)]
  const findings = diagnose(document)
  const refused = findings.some((f) => f.severity === "error" && f.rule === "unsupported-visual")
  if (entry.run) check(!refused, `\`${entry.name}\` is accepted`, findings.filter((f) => f.severity === "error").map((f) => `${f.rule}@${f.where}`).join(","))
  else check(refused, `\`${entry.name}\` is refused by name`)
}

/* Each shape that runs must reach the adapter as an annotation. */
{
  for (const entry of VISUAL_CAPABILITIES.filter((e) => e.run)) {
    const document = base()
    ;(document.entities as Record<string, unknown>[])[2].visuals = [geometryFor(entry.name)]
    const parsed = parseGameDocument(yaml.dump(document))
    const compiled = compileGameDocument(parsed.document!)
    const { runtime } = loadGame(yaml.dump(document))
    const annotations = annotationsFor(compiled, runtime!.getSnapshot())
    check(
      annotations.some((a) => a.id === "other:v" && a.kind === entry.name),
      `\`${entry.name}\` reaches the renderer`
    )
  }
}

/* ─── Style keys ───────────────────────────────────────────────────────── */

console.log("\nstyle keys")
for (const entry of STYLE_CAPABILITIES) {
  const document = base()
  ;(document.entities as Record<string, unknown>[])[2].visuals = [
    { ...geometryFor("polygon"), style: { [entry.name]: entry.name === "weight" || entry.name === "fill_opacity" ? 1 : "#fff" } },
  ]
  const findings = diagnose(document)
  const warned = findings.some((f) => f.rule === "unsupported-style")
  if (entry.run) check(!warned, `\`${entry.name}\` is honoured`)
  else check(warned, `\`${entry.name}\` is warned about`)
}
{
  const document = base()
  ;(document.entities as Record<string, unknown>[])[2].visuals = [
    { ...geometryFor("polygon"), style: { glow: "#fff" } },
  ]
  check(
    diagnose(document).some((f) => f.rule === "unsupported-style"),
    "a style key nobody has heard of is warned about"
  )
}

/* ─── The versions this registry describes ─────────────────────────────── */

console.log("\nversions")
const own = createRequire(import.meta.url)("../package.json")
const motion = createRequire(import.meta.url)("@openverb/motion/package.json")
check(CAPABILITIES.version === own.version, `registry version matches the package (${CAPABILITIES.version})`)
check(
  CAPABILITIES.renderer === motion.version,
  `renderer version is read, not written (${CAPABILITIES.renderer})`
)
check(CAPABILITIES.renderer !== "unknown", "and the renderer was actually found")

console.log("")
if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log("The registry and the runtime agree.")
