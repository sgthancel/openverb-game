#!/usr/bin/env node
/**
 * ov-game — check a game document without opening a browser.
 *
 * Four commands, and `simulate` is the one that matters. `validate` says the
 * document is well formed and `inspect` says what is in it, but neither can
 * tell you the game is playable: a document can satisfy every check and still
 * put the only trigger behind a wall.
 *
 * Exit codes: 0 fine, 1 the document has errors or the run did not finish,
 * 2 the command itself was wrong. Warnings alone do not fail, so CI can gate
 * on errors without being held up by an unused variable - and `--strict` is
 * there for a project that would rather it did.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import { authoringBrief } from "../brief"
import { recordRoute, routeTicks, type CanvasFactory, type ScriptStep } from "../record"
import { CAPABILITIES, type Capability } from "../capabilities"
import { compileGameDocument } from "../compile"
import { parseGameDocument, type Finding } from "../parse"
import { createGame } from "../runtime"
import { validateGameDocument } from "../validate"
import { lintGame } from "../lint"
import type { GameSnapshot } from "../types"

const USAGE = `ov-game — check and play OpenVerb game documents

  ov-game validate <file.ov> [--json] [--strict]
      Every error and warning, with the field path of each.

  ov-game inspect <file.ov> [--json]
      What the document contains and which vocabulary it uses.

  ov-game simulate <file.ov> [--script route.json] [--json] [--ticks N]
      Play it headlessly and report whether it reached an ending.
      With --script the answer is authoritative; without one a built-in
      sweep tries its best and says that is what it did.

  ov-game render <file.ov> <out.svg> --script route.json
      Record that route as one animated SVG that plays in a GitHub or npm
      README. [--fps 10] [--width 720] [--hold 1.5] [--dwell 60] [--no-chrome]

  ov-game brief
      The authoring brief, generated from this runtime's capabilities.
      Give it to whatever is writing your documents.

  ov-game capabilities [--json]
      What this version runs, and what it accepts and ignores.

Exit codes: 0 fine, 1 the document has errors (or did not finish), 2 bad usage.`

type Args = {
  command?: string
  file?: string
  out?: string
  json: boolean
  strict: boolean
  ticks: number
  script?: string
  fps: number
  width: number
  hold: number
  precision: number
  maxFrames: number
  dwell: number
  chrome: boolean
}

function parseArgs(argv: string[]): Args {
  const out: Args = {
    json: false,
    strict: false,
    ticks: 20_000,
    fps: 10,
    width: 720,
    hold: 1.5,
    precision: 1,
    maxFrames: 400,
    dwell: 60,
    chrome: true,
  }
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--json") out.json = true
    else if (arg === "--strict") out.strict = true
    else if (arg === "--no-chrome") out.chrome = false
    else if (arg === "--ticks") out.ticks = Number(argv[++i])
    else if (arg === "--script") out.script = argv[++i]
    else if (arg === "--fps") out.fps = Number(argv[++i])
    else if (arg === "--width") out.width = Number(argv[++i])
    else if (arg === "--hold") out.hold = Number(argv[++i])
    else if (arg === "--precision") out.precision = Number(argv[++i])
    else if (arg === "--max-frames") out.maxFrames = Number(argv[++i])
    else if (arg === "--dwell") out.dwell = Number(argv[++i])
    else rest.push(arg)
  }
  out.command = rest[0]
  out.file = rest[1]
  out.out = rest[2]
  return out
}

function report(findings: Finding[]): void {
  for (const finding of findings) {
    console.log(`  ${finding.severity === "error" ? "error" : "warn "} ${finding.rule}`)
    console.log(`        at ${finding.where || "(document)"}`)
    console.log(`        ${finding.message}`)
  }
}

/** Parse, validate and lint. Shared by every command that reads a file. */
function examine(file: string) {
  const source = readFileSync(file, "utf8")
  const parsed = parseGameDocument(source)
  if (!parsed.document) return { source, document: null, findings: parsed.findings, valid: false }
  const validation = validateGameDocument(parsed.document)
  return {
    source,
    document: parsed.document,
    findings: [...parsed.findings, ...validation.findings, ...lintGame(parsed.document)],
    valid: validation.valid,
  }
}

function cmdValidate(args: Args): number {
  const { document, findings, valid } = examine(args.file!)
  const errors = findings.filter((f) => f.severity === "error").length
  const warnings = findings.length - errors

  if (args.json) {
    console.log(JSON.stringify({ file: args.file, valid, errors, warnings, findings }, null, 2))
  } else {
    console.log(`${args.file}`)
    report(findings)
    console.log(findings.length === 0 ? "  nothing to report" : `  ${errors} error(s), ${warnings} warning(s)`)
    if (valid && document) console.log(`  ${document.game.title} — valid`)
  }

  if (!valid) return 1
  return args.strict && warnings > 0 ? 1 : 0
}

function cmdInspect(args: Args): number {
  const { document, findings, valid } = examine(args.file!)
  if (!document) {
    if (args.json) console.log(JSON.stringify({ file: args.file, valid: false, findings }, null, 2))
    else report(findings)
    return 1
  }

  const entities = document.entities ?? []
  const used = {
    events: [...new Set((document.rules ?? []).map((r) => String(r.on?.event)))].sort(),
    effects: [...new Set((document.rules ?? []).flatMap((r) => (r.do ?? []).map((e) => String(e.type))))].sort(),
    shapes: [...new Set(entities.flatMap((e) => (e.visuals ?? []).map((v) => String(v.kind))))].sort(),
    styles: [...new Set(entities.flatMap((e) => (e.visuals ?? []).flatMap((v) => Object.keys(v.style ?? {}))))].sort(),
  }

  const counts = {
    entities: entities.length,
    shapes: entities.reduce((n, e) => n + (e.visuals ?? []).length, 0),
    solids: entities.filter((e) => e.body?.kind === "solid").length,
    triggers: entities.filter((e) => e.trigger).length,
    dialogs: (document.dialogs ?? []).length,
    options: (document.dialogs ?? []).reduce((n, d) => n + (d.options ?? []).length, 0),
    rules: (document.rules ?? []).length,
    variables: Object.keys(document.variables ?? {}).length,
    endings: (document.rules ?? []).filter((r) => (r.do ?? []).some((e) => e.type === "finish")).length,
  }

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          file: args.file,
          valid,
          title: document.game.title,
          documentVersion: document.version,
          runtime: CAPABILITIES.version,
          renderer: CAPABILITIES.renderer,
          world: { width: document.world.width, height: document.world.height },
          counts,
          used,
          findings: findings.length,
        },
        null,
        2
      )
    )
    return valid ? 0 : 1
  }

  console.log(`${document.game.title}  (${args.file})`)
  console.log(`  runtime ${CAPABILITIES.version}, renderer ${CAPABILITIES.renderer}`)
  console.log(`  world ${document.world.width}×${document.world.height}`)
  console.log("")
  for (const [name, value] of Object.entries(counts)) {
    console.log(`  ${String(value).padStart(5)}  ${name}`)
  }
  console.log("")
  console.log(`  events   ${used.events.join(", ") || "none"}`)
  console.log(`  effects  ${used.effects.join(", ") || "none"}`)
  console.log(`  shapes   ${used.shapes.join(", ") || "none"}`)
  console.log(`  styles   ${used.styles.join(", ") || "none"}`)
  console.log("")
  console.log(`  ${findings.length} finding(s) — run validate to read them`)
  return valid ? 0 : 1
}

/**
 * A route is read in one place.
 *
 * `ScriptStep` and the loop that flattens it to one input per tick live in
 * `src/record.ts`, because `simulate` and `render` both drive a game from the
 * same `.route.json` and two loops interpreting the same file were two chances
 * to disagree about it. A clip that showed a route playing differently from the
 * way the checks played it would be worse than no clip.
 */
export type { ScriptStep } from "../record"

/**
 * Play a game and report whether it reached an ending.
 *
 * WITH `--script` THIS IS AUTHORITATIVE. The route either ends the game or it
 * does not; if it stops working after an edit, the edit broke it.
 *
 * WITHOUT ONE IT IS NOT. The fallback sweeps the room and answers whatever
 * dialogs turn up, which catches an unreachable trigger often enough to be
 * worth running - but a walker that does not understand the room cannot
 * promise to finish one with walls in it. A negative result from the sweep
 * means "the sweep did not get there", and the output says that rather than
 * pronouncing the game broken. Telling the two apart is why `--script` exists.
 */
function cmdSimulate(args: Args): number {
  const { document, findings, valid } = examine(args.file!)
  if (!document || !valid) {
    if (args.json) console.log(JSON.stringify({ file: args.file, valid: false, findings }, null, 2))
    else {
      report(findings)
      console.log("  not simulated: the document has errors")
    }
    return 1
  }

  const compiled = compileGameDocument(document)
  const runtime = createGame(compiled)
  let snapshot: GameSnapshot = runtime.getSnapshot()
  const playerX = () => snapshot.entities.find((e) => e.id === compiled.player.id)!.x

  const script: ScriptStep[] | null = args.script
    ? (JSON.parse(readFileSync(args.script, "utf8")) as ScriptStep[])
    : null

  if (script) {
    for (const input of routeTicks(script)) {
      if (runtime.getSnapshot().status !== "running") break
      runtime.step(input)
    }
    snapshot = runtime.getSnapshot()
  } else {
    /**
     * A boustrophedon sweep: east until blocked, down a little, west until
     * blocked, down a little. It covers a plain room and it does not cover a
     * room with interior walls, which is why its result is always reported as
     * the sweep's and never as the game's.
     */
    const across: ("right" | "left")[] = ["right", "left"]
    let lane = 0
    let spent = 0
    const tried = new Set<string>()

    while (snapshot.status === "running" && spent < args.ticks) {
      if (snapshot.activeDialog) {
        const dialog = snapshot.activeDialog
        const next = dialog.options.find((o) => !tried.has(`${dialog.id}:${o.id}`))
        if (next) {
          tried.add(`${dialog.id}:${next.id}`)
          runtime.step({ choice: { dialogId: dialog.id, optionId: next.id } })
        } else runtime.step()
        snapshot = runtime.getSnapshot()
        spent += 1
        continue
      }

      const heading = across[lane % 2]
      let still = 0
      let last = playerX()
      while (snapshot.status === "running" && still < 4 && spent < args.ticks && !snapshot.activeDialog) {
        runtime.step({ directions: { [heading]: true } })
        snapshot = runtime.getSnapshot()
        spent += 1
        const now = playerX()
        still = now === last ? still + 1 : 0
        last = now
      }
      // Down by less than the player's own height, so no band is skipped.
      for (let i = 0; i < 6 && snapshot.status === "running" && spent < args.ticks; i++) {
        runtime.step({ directions: { down: true } })
        snapshot = runtime.getSnapshot()
        spent += 1
      }
      lane += 1
      // Back to the top for another pass, dialogs forgotten, so a room whose
      // state has moved on since the first lap gets a second look.
      if (lane % 40 === 0) {
        tried.clear()
        for (let i = 0; i < 400 && snapshot.status === "running" && spent < args.ticks; i++) {
          runtime.step({ directions: { up: true } })
          snapshot = runtime.getSnapshot()
          spent += 1
        }
      }
    }
  }

  const finished = snapshot.status === "won" || snapshot.status === "lost"

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          file: args.file,
          driver: script ? "script" : "sweep",
          finished,
          status: snapshot.status,
          outcome: snapshot.outcome,
          ticks: snapshot.tick,
          seconds: Number((snapshot.tick / compiled.tickRate).toFixed(2)),
          variables: snapshot.variables,
          warnings: findings.filter((f) => f.severity === "warn").length,
        },
        null,
        2
      )
    )
  } else {
    console.log(`${document.game.title}  (${args.file})`)
    console.log(`  driven by ${script ? `the route in ${args.script}` : "the built-in sweep"}`)
    if (finished) {
      const seconds = (snapshot.tick / compiled.tickRate).toFixed(2)
      console.log(`  reached an ending: ${snapshot.status} after ${snapshot.tick} ticks (${seconds}s)`)
      if (snapshot.outcome?.message) console.log(`  "${snapshot.outcome.message}"`)
    } else if (script) {
      console.log(`  THE ROUTE DID NOT FINISH THE GAME (stopped at tick ${snapshot.tick}).`)
      console.log("  It worked once. Something it depended on has moved.")
    } else {
      console.log(`  The sweep did not reach an ending in ${args.ticks} ticks.`)
      console.log("  That is a statement about the sweep, not a verdict on the game: a")
      console.log("  walker that does not understand the room cannot promise to finish")
      console.log("  one with walls in it. Write a route and pass --script for an answer")
      console.log("  worth trusting.")
    }
    console.log(`  variables: ${JSON.stringify(snapshot.variables)}`)
  }

  return finished ? 0 : 1
}

function cmdCapabilities(args: Args): number {
  const lists: [string, Capability[]][] = [
    ["events", CAPABILITIES.events],
    ["effects", CAPABILITIES.effects],
    ["comparisons", CAPABILITIES.comparisons],
    ["variables", CAPABILITIES.variables],
    ["components", CAPABILITIES.components],
    ["shapes", CAPABILITIES.visuals],
    ["style", CAPABILITIES.style],
  ]
  if (args.json) {
    console.log(JSON.stringify(CAPABILITIES, null, 2))
    return 0
  }
  console.log(`@openverb/game ${CAPABILITIES.version}, drawing through @openverb/motion ${CAPABILITIES.renderer}`)
  for (const [name, list] of lists) {
    console.log(`\n  ${name}`)
    for (const entry of list) {
      console.log(`    ${entry.run ? "runs" : "----"}  ${entry.name}`)
      if (!entry.run && entry.note) console.log(`            ${entry.note}`)
    }
  }
  return 0
}

/**
 * A canvas that writes SVG, borrowed from the renderer that draws the films.
 *
 * BY PATH, NOT BY SPECIFIER, and that needs saying. Motion ships
 * `scripts/svg-canvas.mjs` inside its tarball but its `exports` map names only
 * `.` and `./package.json`, so `require("@openverb/motion/scripts/svg-canvas.mjs")`
 * fails with ERR_PACKAGE_PATH_NOT_EXPORTED however present the file is. What is
 * exported is `./package.json`, so resolving that and walking to its sibling is
 * a supported way to reach a file the package deliberately publishes — it works
 * for anyone who installs this package, not just inside this repo.
 *
 * It is a workaround and it is filed as one: sgthancel/openverb-motion#1 asks
 * for a `./svg-canvas` subpath. When that lands this becomes a plain import.
 *
 * Imported dynamically because it is ESM and this CLI is CommonJS, which is the
 * only reason `render` is asynchronous. The recording itself is not.
 */
/**
 * A real `import()`, surviving the CommonJS build.
 *
 * This package compiles to CommonJS, and for a CommonJS target TypeScript
 * rewrites `await import(x)` into `require(x)` — which cannot load an `.mjs`
 * file at all, so the first version of this failed with "Cannot find module"
 * pointing at a file that was plainly sitting there. Constructing the function
 * keeps the `import` out of the compiler's reach, so what runs is the real one.
 *
 * Confined to this line, and nothing in the browser path goes near it.
 */
const esmImport = new Function("url", "return import(url)") as (url: string) => Promise<unknown>

async function svgCanvasFactory(): Promise<CanvasFactory> {
  const require_ = createRequire(__filename)
  let root: string
  try {
    root = dirname(require_.resolve("@openverb/motion/package.json"))
  } catch {
    throw new Error(
      "@openverb/motion is not installed, so there is no canvas to draw into. " +
        "`ov-game render` needs it; the rest of the commands do not."
    )
  }
  const file = join(root, "scripts", "svg-canvas.mjs")
  let loaded: { svgCanvas?: CanvasFactory }
  try {
    loaded = (await esmImport(pathToFileURL(file).href)) as { svgCanvas?: CanvasFactory }
  } catch (cause) {
    throw new Error(
      `@openverb/motion ${String(require_("@openverb/motion/package.json").version)} does not ` +
        `ship scripts/svg-canvas.mjs, which \`ov-game render\` draws through ` +
        `(${cause instanceof Error ? cause.message : String(cause)})`
    )
  }
  if (typeof loaded.svgCanvas !== "function") {
    throw new Error("scripts/svg-canvas.mjs no longer exports `svgCanvas`")
  }
  return loaded.svgCanvas
}

/**
 * Record a route as an animated SVG that plays in a README.
 *
 * The route is required rather than optional, unlike `simulate`. A sweep that
 * wanders a room until something happens is a reasonable way to look for an
 * unreachable trigger and a terrible thing to publish as a demonstration of
 * your game, so there is no fallback here on purpose.
 */
async function cmdRender(args: Args): Promise<number> {
  if (!args.out) {
    console.error("ov-game render: needs an output path.\n")
    console.error(USAGE)
    return 2
  }
  if (!args.script) {
    console.error(
      "ov-game render: needs --script route.json.\n\n" +
        "  A recording is a performance, so it has to be choreographed. The\n" +
        "  sweep that `simulate` falls back on wanders until something happens,\n" +
        "  which is useful for finding an unreachable trigger and is not a clip\n" +
        "  anyone should publish.\n"
    )
    return 2
  }

  const { document, findings, valid } = examine(args.file!)
  if (!document || !valid) {
    report(findings)
    console.log("  not recorded: the document has errors")
    return 1
  }

  const compiled = compileGameDocument(document)
  const script = JSON.parse(readFileSync(args.script, "utf8")) as ScriptStep[]
  const canvasFor = await svgCanvasFactory()

  const recording = recordRoute(compiled, script, canvasFor, {
    width: args.width,
    fps: args.fps,
    hold: args.hold,
    precision: args.precision,
    maxFrames: args.maxFrames,
    dwell: args.dwell,
    chrome: args.chrome,
  })

  mkdirSync(dirname(args.out), { recursive: true })
  writeFileSync(args.out, recording.svg)

  if (args.json) {
    const { svg: _svg, ...rest } = recording
    console.log(JSON.stringify({ file: args.file, out: args.out, ...rest }, null, 2))
    return recording.status === "won" ? 0 : 1
  }

  const saved = Math.round((1 - recording.emitted / Math.max(1, recording.slots)) * 100)
  console.log(`  ${compiled.meta.title}`)
  console.log(
    `  ${recording.frames} frames at ${args.fps}fps = ${recording.seconds.toFixed(1)}s, ` +
      `${recording.width}×${recording.height}, from ${recording.ticks} ticks`
  )
  console.log(
    `  ${recording.distinct} distinct shapes, ${recording.shared} drawn once, ` +
      `${recording.emitted} references instead of ${recording.slots} (${saved}% fewer)`
  )
  console.log(`  ${(recording.bytes / 1024).toFixed(0)} KB  ${args.out}`)
  console.log(`  ended: ${recording.status}`)
  if (recording.status !== "won") {
    console.log("  the route did not reach a winning ending — recorded anyway")
  }
  return recording.status === "won" ? 0 : 1
}

async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv)

  if (!args.command || args.command === "help" || args.command === "--help") {
    console.log(USAGE)
    return args.command ? 0 : 2
  }

  if (args.command === "brief") {
    console.log(authoringBrief())
    return 0
  }
  if (args.command === "capabilities") return cmdCapabilities(args)

  if (!args.file) {
    console.error(`ov-game ${args.command}: needs a file.\n`)
    console.error(USAGE)
    return 2
  }

  try {
    switch (args.command) {
      case "validate":
        return cmdValidate(args)
      case "inspect":
        return cmdInspect(args)
      case "simulate":
        return cmdSimulate(args)
      case "render":
        return await cmdRender(args)
      default:
        console.error(`ov-game: no command \`${args.command}\`.\n`)
        console.error(USAGE)
        return 2
    }
  } catch (cause) {
    console.error(`ov-game: ${cause instanceof Error ? cause.message : String(cause)}`)
    return 2
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code
  },
  (cause: unknown) => {
    console.error(`ov-game: ${cause instanceof Error ? cause.message : String(cause)}`)
    process.exitCode = 2
  }
)
