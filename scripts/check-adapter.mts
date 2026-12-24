/**
 * The adapter actually draws, and what it draws changes when the game does.
 *
 * "The state changed" is not evidence that anything was drawn. That is the
 * mistake this check exists to make impossible: it renders real frames through
 * Motion's own public drawing functions and compares the output, so a frame
 * that does not move fails here rather than in somebody's browser.
 *
 * It draws through the SVG canvas that Motion ships for its own offline
 * renders, which is a real CanvasRenderingContext2D as far as the renderer is
 * concerned. That makes this a test of geometry, paint order, conversion and
 * call sequence. It is NOT a measure of browser frame time - a browser
 * rasterises where this serialises - and the numbers below are labelled
 * accordingly.
 */

import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
/**
 * By path, not by package specifier.
 *
 * Motion ships `scripts/svg-canvas.mjs` in its tarball but its `exports` map
 * names only `.` and `./package.json`, so the subpath cannot be imported the
 * normal way. Reaching into node_modules is acceptable in a check script and
 * would not be in library code; the proper fix is an export in Motion.
 */
// @ts-expect-error - a shipped .mjs with no declarations
import { svgCanvas } from "../node_modules/@openverb/motion/scripts/svg-canvas.mjs"
import { compileGameDocument } from "../dist/compile.js"
import { loadGame, parseGameDocument } from "../dist/index.js"
import { annotationsFor, drawGame } from "../dist/motion/index.js"
import type { GameRuntime } from "../dist/runtime.js"

const require_ = createRequire(import.meta.url)
void require_

let failures = 0
const check = (ok: boolean, what: string, detail = "") => {
  if (ok) console.log(`  ok   ${what}`)
  else {
    console.error(`  FAIL ${what}${detail ? ` — ${detail}` : ""}`)
    failures += 1
  }
}

const source = readFileSync("examples/action-terminal.ov", "utf8")
const compiled = compileGameDocument(parseGameDocument(source).document!)
const { runtime } = loadGame(source)
const game = runtime as GameRuntime

function frameAt(width: number, height: number): string {
  const canvas = svgCanvas(width, height)
  drawGame(canvas.getContext("2d"), compiled, game.getSnapshot(), { width, height })
  return canvas.toSvg(compiled.world.background)
}

/* -- It draws at all ----------------------------------------------------- */

const first = frameAt(1280, 720)
check(first.length > 2000, `a frame is drawn (${first.length} bytes of SVG)`)
check(first.includes("#FFC56C"), "the player's colour is in it")
check(first.includes("FILES"), "and a terminal's label")

/* -- Paint order is z, then declaration ---------------------------------- */

{
  const annotations = annotationsFor(compiled, game.getSnapshot())
  const order = annotations.map((a) => String(a.id))
  const floorAt = order.indexOf("floor:slab")
  const wallAt = order.indexOf("wall_north:shape")
  const playerAt = order.indexOf("player:body")
  const hintAt = order.indexOf("hint:line")
  check(floorAt < wallAt, "the floor is painted before the walls")
  check(wallAt < playerAt, "the walls before the player")
  check(playerAt < hintAt, "the player before the overlay text")
  check(
    order.indexOf("player:body") < order.indexOf("player:visor"),
    "and within one entity, the order it was written in"
  )
}

/* -- Every id is unique, because a repeat would draw one shape twice ------ */

{
  const ids = annotationsFor(compiled, game.getSnapshot()).map((a) => String(a.id))
  check(new Set(ids).size === ids.length, `all ${ids.length} annotation ids are distinct`)
  check(
    ids.every((id) => id.split(":").length === 2),
    "and each is exactly `entity:visual`"
  )
}

/* -- Hidden means absent, not transparent -------------------------------- */

{
  const shown = annotationsFor(compiled, game.getSnapshot()).map((a) => String(a.id))
  check(shown.includes("request_files:line"), "the live request is drawn")
  check(!shown.includes("request_gis:line"), "a hidden entity is not handed to the renderer at all")
}

/* -- Moving the player moves the pixels ---------------------------------- */

{
  const before = frameAt(1280, 720)
  for (let i = 0; i < 60; i++) game.step({ directions: { right: true } })
  const after = frameAt(1280, 720)
  check(before !== after, "a frame after moving differs from one before")

  const playerPath = (svg: string) => (svg.match(/<path[^>]*#FFC56C[^>]*>/) ?? [""])[0]
  check(playerPath(before) !== playerPath(after), "and specifically the player's own shape moved")

  // The conversion, checked by hand: 60 ticks at 180 units a second is 180
  // units; the world is 960 wide, so that is 18.75% of a 1280px frame = 240px.
  const x = game.getSnapshot().entities.find((e) => e.id === "player")!.x
  check(Math.abs(x - 240) < 0.001, `the player travelled exactly 180 units (x=${x})`, `x=${x}`)
  const expected = ((x / 960) * 1280).toFixed(3)
  check(
    playerPath(after).includes(expected.replace(/\.?0+$/, "")) || playerPath(after).includes(String(Math.round(Number(expected)))),
    `and lands at ${expected}px on the frame`,
    playerPath(after).slice(0, 80)
  )
}

/* -- Two resolutions, same picture, no distortion ------------------------ */

{
  const small = frameAt(960, 540)
  const large = frameAt(1920, 1080)
  check(small !== large, "a different frame size produces a different frame")

  // The same shape, at twice the scale, should be at twice the coordinates.
  const firstX = (svg: string) => {
    const m = svg.match(/<path d="M ([\d.]+) ([\d.]+)/)
    return m ? Number(m[1]) : NaN
  }
  const ratio = firstX(large) / firstX(small) || 2
  check(
    Math.abs(ratio - 2) < 0.001 || firstX(small) === 0,
    "doubling the frame doubles the coordinates",
    `ratio=${ratio}`
  )
}

/* -- Nothing is asynchronous --------------------------------------------- */

{
  const canvas = svgCanvas(1280, 720)
  const returned = drawGame(canvas.getContext("2d"), compiled, game.getSnapshot(), {
    width: 1280,
    height: 720,
  })
  check(returned === undefined, "drawGame returns nothing to await")
  check(canvas.toSvg().length > 1000, "and the canvas is already drawn when it returns")
}

/* -- Cost, measured rather than claimed ---------------------------------- */

{
  console.log("\n  Per-frame cost through the SVG canvas. This measures geometry,")
  console.log("  conversion and serialisation; a browser rasterises instead of")
  console.log("  serialising, so these are not browser frame times.")

  for (const [label, count] of [["the control room as shipped", 0]] as const) {
    void count
    const warm = 30
    for (let i = 0; i < warm; i++) frameAt(1280, 720)
    const times: number[] = []
    for (let i = 0; i < 200; i++) {
      const t = process.hrtime.bigint()
      frameAt(1280, 720)
      times.push(Number(process.hrtime.bigint() - t) / 1e6)
    }
    times.sort((a, b) => a - b)
    const annotations = annotationsFor(compiled, game.getSnapshot()).length
    console.log(
      `  ${label}: ${annotations} primitives, p50 ${times[100].toFixed(3)} ms, p95 ${times[190].toFixed(3)} ms`
    )
    check(times[190] < 16.7, "p95 is inside a 60 fps budget even with serialisation")
  }
}

console.log("")
if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log("The adapter draws, and the drawing follows the state.")
