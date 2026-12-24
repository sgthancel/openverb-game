/**
 * Play both bundled games to their ending, with nothing but input.
 *
 * This is the check the whole package exists to pass. Everything else proves a
 * part works; this proves a document is a game - that a player holding arrow
 * keys can get from the start to an outcome, and that the engine knew when
 * they had.
 *
 * The second fixture is run by the same code with nothing changed, which is
 * the only way to show the first game is not secretly built into the runtime.
 */

import { readFileSync } from "node:fs"
import { loadGame } from "../dist/index.js"
import type { GameRuntime } from "../dist/runtime.js"
import type { GameSnapshot } from "../dist/types.js"

let failures = 0
const fail = (message: string) => {
  console.error(`  FAIL ${message}`)
  failures += 1
}
const pass = (message: string) => console.log(`  ok   ${message}`)

function open(path: string): GameRuntime {
  const { runtime, findings } = loadGame(readFileSync(path, "utf8"))
  if (!runtime) {
    for (const f of findings) console.error(`  ${f.severity} ${f.rule} @ ${f.where}: ${f.message}`)
    throw new Error(`${path} would not load`)
  }
  for (const f of findings) console.log(`  note ${f.severity} ${f.rule} @ ${f.where}`)
  return runtime
}

const at = (runtime: GameRuntime, id: string) =>
  runtime.getSnapshot().entities.find((e) => e.id === id)!

/** Hold one direction until a condition holds, or give up and say where. */
function walk(
  runtime: GameRuntime,
  direction: "up" | "down" | "left" | "right",
  done: (player: { x: number; y: number }, snapshot: GameSnapshot) => boolean,
  what: string
): void {
  for (let i = 0; i < 3000; i++) {
    if (done(at(runtime, "player"), runtime.getSnapshot())) {
      pass(`${what} (${runtime.getSnapshot().tick} ticks in)`)
      return
    }
    runtime.step({ directions: { [direction]: true } })
  }
  const p = at(runtime, "player")
  fail(`could not ${what} — stuck at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}`)
}

/* ─── The control room ─────────────────────────────────────────────────── */

console.log("examples/action-terminal.ov")
{
  const game = open("examples/action-terminal.ov")
  const snap = () => game.getSnapshot()

  if (snap().status !== "running") fail(`starts ${snap().status}`)
  if (snap().variables.score !== 0) fail("starts with a score")

  // The doorway is the only way east, so this also proves the walls block.
  walk(game, "right", (p) => p.x >= 560, "crossed the room through the doorway")
  walk(game, "up", (p) => p.y <= 60, "reached the files bay")
  walk(game, "right", (_p, s) => s.activeDialog !== null, "opened the files terminal")

  if (snap().activeDialog?.id !== "d_files") fail(`opened ${snap().activeDialog?.id}`)

  /**
   * A choice for a dialog that is not the open one is dropped in silence.
   * That is what a click arriving from a dialog that has just closed looks
   * like, and a host should not have to filter its own race.
   *
   * The same-tick guard - a choice cannot answer a dialog that opened during
   * the very same tick - is checked in check-rules.mts, where it can be set
   * up exactly rather than depended on by accident.
   */
  game.step({ choice: { dialogId: "d_gis", optionId: "buffer" } })
  if (snap().variables.stage !== 0) fail("a choice for a dialog that is not open was accepted")
  else pass("a stale choice for another dialog is ignored")

  game.step({ choice: { dialogId: "d_files", optionId: "remove" } })
  if (snap().activeDialog === null) fail("a wrong answer closed the dialog")
  else if (snap().variables.score !== 0) fail("a wrong answer scored")
  else pass("a wrong answer keeps the dialog open and scores nothing")
  if (!snap().feedback?.includes("deletes a folder")) fail("no feedback for the wrong answer")
  else pass("the wrong answer explains itself")

  game.step({ choice: { dialogId: "d_files", optionId: "create" } })
  if (snap().variables.stage !== 1) fail(`stage is ${snap().variables.stage} after the first answer`)
  else if (snap().variables.score !== 100) fail(`score is ${snap().variables.score}`)
  else pass("the right answer scores once, advances, and closes the dialog")

  const shown = snap().entities
  if (shown.find((e) => e.id === "request_files")?.hidden !== true) fail("request 1 is still shown")
  if (shown.find((e) => e.id === "request_gis")?.hidden !== false) fail("request 2 is still hidden")
  if (!failures) pass("the brief on the wall swapped to the next request")

  // Walking back onto an answered plate must not pay again.
  const before = snap().variables.score
  walk(game, "left", (p) => p.x <= 560, "stepped off the files terminal")
  walk(game, "right", (_p, s) => s.feedback?.includes("files and folders") === true, "returned to it")
  if (snap().variables.score !== before) fail("re-entering an answered terminal scored again")
  else pass("re-entering an answered terminal pays nothing and says why")

  walk(game, "left", (p) => p.x <= 560, "left the files bay")
  walk(game, "down", (p) => p.y >= 250, "reached the gis bay")
  walk(game, "right", (_p, s) => s.activeDialog !== null, "opened the gis terminal")
  if (snap().activeDialog?.id !== "d_gis") fail(`opened ${snap().activeDialog?.id}`)
  game.step()
  game.step({ choice: { dialogId: "d_gis", optionId: "buffer" } })
  if (snap().variables.stage !== 2) fail("the second answer did not advance")
  else pass("the second request is answered")

  walk(game, "left", (p) => p.x <= 560, "left the gis bay")
  walk(game, "down", (p) => p.y >= 440, "reached the crm bay")
  walk(game, "right", (_p, s) => s.activeDialog !== null, "opened the crm terminal")
  game.step()
  game.step({ choice: { dialogId: "d_crm", optionId: "find" } })

  const end = game.getSnapshot()
  if (end.status !== "won") fail(`finished ${end.status}`)
  else pass(`finished won, ${end.variables.score} points, tick ${end.tick}`)
  if (end.outcome?.outcome !== "won") fail("no outcome recorded")
  if (end.activeDialog !== null) fail("a dialog survived the ending")

  const frozen = game.step({ directions: { right: true } })
  if (frozen.tick !== end.tick) fail("the game kept ticking after it ended")
  else pass("a finished game ignores further input")

  game.reset()
  const fresh = game.getSnapshot()
  if (fresh.tick !== 0 || fresh.status !== "running" || fresh.variables.score !== 0) {
    fail("reset did not return to the start")
  } else if (at(game, "player").x !== 60) {
    fail(`reset left the player at x=${at(game, "player").x}`)
  } else pass("reset returns the position, the variables and the status")
}

/* ─── The second fixture, same engine, no changes ──────────────────────── */

console.log("\nexamples/collect-and-finish.ov")
{
  const game = open("examples/collect-and-finish.ov")
  const snap = () => game.getSnapshot()

  walk(game, "right", (_p, s) => s.variables.coins === 1, "collected the first coin")
  walk(game, "down", (_p, s) => s.variables.coins === 2, "collected the second coin")
  walk(game, "left", (_p, s) => s.variables.coins === 3, "collected the third coin")
  if (snap().status !== "running") fail("ended before reaching the door")
  walk(game, "up", (_p, s) => s.status === "won", "reached the open door")

  const end = game.getSnapshot()
  if (end.status !== "won") fail(`finished ${end.status}`)
  else pass(`finished won at tick ${end.tick} with ${end.variables.coins} coins`)
}

console.log("")
if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log("Both games played to their ending.")
