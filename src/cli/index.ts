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

import { readFileSync } from "node:fs"
import { authoringBrief } from "../brief"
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

  ov-game brief
      The authoring brief, generated from this runtime's capabilities.
      Give it to whatever is writing your documents.

  ov-game capabilities [--json]
      What this version runs, and what it accepts and ignores.

Exit codes: 0 fine, 1 the document has errors (or did not finish), 2 bad usage.`

type Args = {
  command?: string
  file?: string
  json: boolean
  strict: boolean
  ticks: number
  script?: string
}

function parseArgs(argv: string[]): Args {
  const out: Args = { json: false, strict: false, ticks: 20_000 }
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--json") out.json = true
    else if (arg === "--strict") out.strict = true
    else if (arg === "--ticks") out.ticks = Number(argv[++i])
    else if (arg === "--script") out.script = argv[++i]
    else rest.push(arg)
  }
  out.command = rest[0]
  out.file = rest[1]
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
 * A recorded run: hold a direction for a while, wait, or answer a dialog.
 *
 * Deliberately readable rather than compact. A route is what an author writes
 * by hand to prove a way through still works after they have moved a wall, so
 * it has to be editable without a tool.
 */
export type ScriptStep =
  | { hold: "up" | "down" | "left" | "right"; ticks: number }
  | { wait: number }
  | { choice: [string, string] }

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
    for (const step of script) {
      if (snapshot.status !== "running") break
      if ("choice" in step) {
        runtime.step({ choice: { dialogId: step.choice[0], optionId: step.choice[1] } })
      } else if ("wait" in step) {
        for (let i = 0; i < step.wait && runtime.getSnapshot().status === "running"; i++) runtime.step()
      } else {
        for (let i = 0; i < step.ticks && runtime.getSnapshot().status === "running"; i++) {
          runtime.step({ directions: { [step.hold]: true } })
        }
      }
      snapshot = runtime.getSnapshot()
    }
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

function main(argv: string[]): number {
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

process.exitCode = main(process.argv.slice(2))
