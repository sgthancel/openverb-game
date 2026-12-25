/**
 * Play all three bundled games to their ending, with nothing but input.
 *
 * This is the check the whole package exists to pass. Everything else proves a
 * part works; this proves a document is a game - that a player holding arrow
 * keys can get from the start to an outcome, and that the engine knew when
 * they had.
 *
 * The other fixtures run through the same code with nothing changed, which is
 * the only way to show the first game is not secretly built into the runtime.
 * They were chosen to be unlike it: one has no dialogs at all, and one is a
 * documentary adapted from a motion story, where the win condition is an
 * order of operations rather than an answer.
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

/* ─── The third fixture: both endings, and the order that decides which ── */

/**
 * This one is played by its shipped route rather than by a hand-written walk,
 * because the route file is itself a thing that can rot. If the map moves and
 * the route stops reaching the lots, this fails - which is what happened the
 * first time it was written, and the reason it is checked here rather than
 * trusted.
 *
 * Both endings are played. A game with an unreachable ending is a game with
 * an ending nobody has read, and `no-finish` only catches the case where
 * there is no ending at all.
 */
const drive = (doc: string, file: string, swap: Record<string, string> = {}) => {
  const game = open(doc)
  const route = JSON.parse(readFileSync(file, "utf8")) as Array<Record<string, never>>
  for (const raw of route) {
    const step = raw as unknown as {
      hold?: string
      ticks?: number
      wait?: number
      choice?: [string, string]
    }
    if (step.choice) {
      const [dialogId, optionId] = step.choice
      game.step({ choice: { dialogId, optionId: swap[optionId + "@" + dialogId] ?? swap[dialogId] ?? optionId } })
    } else if (step.wait) {
      for (let i = 0; i < step.wait; i++) game.step()
    } else {
      for (let i = 0; i < (step.ticks ?? 0); i++) game.step({ directions: { [step.hold!]: true } })
    }
  }
  return game.getSnapshot()
}

const SLEEP = "examples/somewhere-to-sleep.ov"
console.log(`\n${SLEEP}`)
{
  const won = drive(SLEEP, "examples/somewhere-to-sleep.route.json")
  if (won.status !== "won") fail(`the shipped route finished ${won.status}, not won`)
  else pass(`the shipped route reached the site at tick ${won.tick}`)

  /**
   * The story's own arithmetic. Scene six of the source document totals the
   * cost of looking as "Market 15 · Curb 10 · Private 20". The route visits
   * all three, asks the owner (5), and is turned away at the gate once (10).
   */
  if (won.variables.minutes !== 60) fail(`spent ${won.variables.minutes} minutes, expected 60`)
  else pass("spent 60 minutes — 15 + 10 + 20 + 5 + 10, the story's own numbers")

  if (won.variables.confirmed !== true) fail("won without a confirmed space")
  else pass("the space was arranged before arriving, not on arrival")

  for (const seen of ["seen_market", "seen_curb", "seen_private"]) {
    if (won.variables[seen] !== true) fail(`the route never reached ${seen.slice(5)}`)
  }
  pass("the route reaches all three refusals")

  /** Sleeping where you should not costs enough to miss the gate. */
  const lost = drive(SLEEP, "examples/somewhere-to-sleep.route.json", {
    d_market: "stay",
    d_curb: "stay",
    d_private: "stay",
  })
  if (lost.status !== "lost") fail(`parking everywhere finished ${lost.status}, not lost`)
  else pass(`parking at all three lots arrives too late — ${lost.variables.minutes} minutes`)
  if ((lost.variables.minutes as number) < 75) fail("the losing route did not actually pass the deadline")
}

console.log("\nexamples/night-circuit.ov")
{
  const CIRCUIT = "examples/night-circuit.ov"
  const clean = drive(CIRCUIT, "examples/night-circuit.route.json")
  if (clean.status !== "won") fail(`the shipped lap finished ${clean.status}, not won`)
  else pass(`the shipped lap is clean — won at tick ${clean.tick}`)
  if (clean.variables.checkpoints !== 3) fail(`passed ${clean.variables.checkpoints} checkpoints, expected 3`)
  else pass("all three checkpoints, in order")
  if (clean.variables.grit !== 0) fail(`the clean line touched the gravel ${clean.variables.grit} times`)
  else pass("the wide line misses both gravel patches")

  /**
   * The gravel has to cost something, and the cost has to be a real decision.
   *
   * This drives the inside line: tight enough to clip both patches on the way
   * round. If it ever stops losing, the hazard has become decoration — and if
   * it stops being quicker than the clean lap, the choice it offers is not a
   * choice. Both are asserted, because a trade-off nobody would take is the
   * same as no trade-off.
   */
  const tight = drive(CIRCUIT, "examples/night-circuit.tight.route.json")
  if (tight.status !== "lost") fail(`the inside line finished ${tight.status}, not lost`)
  else pass(`the inside line clips the gravel twice and loses at tick ${tight.tick}`)
  if (tight.variables.grit !== 2) fail(`the inside line picked up ${tight.variables.grit} grit, expected 2`)
  if (tight.variables.checkpoints !== 3) fail("the inside line missed a checkpoint, so it is not a fair comparison")
  if (tight.tick >= clean.tick) {
    fail(`the inside line took ${tight.tick} ticks against the clean lap's ${clean.tick} — it is not actually quicker`)
  } else {
    pass(`and it really is quicker: ${tight.tick} ticks against ${clean.tick}`)
  }
}

console.log("")
if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log("All four games played to their endings.")
