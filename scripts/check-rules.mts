/**
 * The interpreter, and the parts of a tick whose order is observable.
 *
 * Built on small documents written here rather than on the bundled games, so
 * each case is exactly the case and nothing is depended on by accident. The
 * same-tick dialog guard in particular needs a trigger and a choice arriving
 * together, which cannot be arranged by walking a real game.
 */

import { loadGame } from "../dist/index.js"
import type { GameRuntime } from "../dist/runtime.js"
import * as yaml from "js-yaml"

let failures = 0
const check = (ok: boolean, what: string, detail = "") => {
  if (ok) console.log(`  ok   ${what}`)
  else {
    console.error(`  FAIL ${what}${detail ? ` — ${detail}` : ""}`)
    failures += 1
  }
}

const SQUARE = [[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]]

/** A one-room game, with whatever rules the case needs. */
function game(extra: Record<string, unknown>): GameRuntime {
  const document = {
    name: "case",
    version: "1.0.0",
    profile: "game",
    game: { title: "Case" },
    world: { width: 960, height: 540 },
    settings: { player_id: "player" },
    entities: [
      {
        id: "player",
        position: [0, 0],
        body: { kind: "dynamic", bounds: [0, 0, 20, 20] },
        controller: { kind: "top_down", speed: 120 },
        visuals: [{ id: "s", kind: "polygon", geometry: { type: "Polygon", coordinates: SQUARE } }],
      },
      { id: "pad", position: [200, 0], trigger: { bounds: [0, 0, 100, 100] } },
      { id: "far", position: [600, 0], trigger: { bounds: [0, 0, 100, 100] } },
    ],
    ...extra,
  }
  const { runtime, findings } = loadGame(yaml.dump(document))
  if (!runtime) {
    for (const f of findings) console.error(`     ${f.severity} ${f.rule} @ ${f.where}: ${f.message}`)
    throw new Error("the case document would not load")
  }
  return runtime
}

/** Hold right until a condition holds. */
function right(runtime: GameRuntime, done: () => boolean, ticks = 2000): boolean {
  for (let i = 0; i < ticks; i++) {
    if (done()) return true
    runtime.step({ directions: { right: true } })
  }
  return done()
}

/* -- Effects apply in the order they are listed -------------------------- */

{
  const g = game({
    variables: { n: { type: "integer", initial: 0 }, seen: { type: "boolean", initial: false } },
    rules: [
      {
        id: "r",
        on: { event: "start" },
        do: [
          { type: "add", var: "n", value: 5 },
          { type: "set", var: "n", value: 1 },
          { type: "add", var: "n", value: 2 },
          { type: "set", var: "seen", value: true },
          { type: "finish", outcome: "won" },
        ],
      },
    ],
  })
  const s = g.getSnapshot()
  check(s.variables.n === 3, "effects apply in order (5, then set 1, then +2 = 3)", `n=${s.variables.n}`)
  check(s.status === "won", "finish on start ends the game immediately")
}

/* -- Rules fire in document order, and a later one sees the earlier ------- */

{
  const g = game({
    variables: { n: { type: "integer", initial: 0 } },
    rules: [
      { id: "first", on: { event: "start" }, do: [{ type: "set", var: "n", value: 7 }] },
      {
        id: "second",
        on: { event: "start" },
        when: { all: [{ var: "n", op: "eq", value: 7 }] },
        do: [{ type: "add", var: "n", value: 1 }],
      },
      { id: "end", on: { event: "trigger_enter", trigger_id: "far" }, do: [{ type: "finish", outcome: "won" }] },
    ],
  })
  check(g.getSnapshot().variables.n === 8, "a later rule sees what an earlier one did this tick")
}

/* -- Nothing after finish ------------------------------------------------ */

{
  const g = game({
    variables: { n: { type: "integer", initial: 0 } },
    rules: [
      {
        id: "r",
        on: { event: "start" },
        do: [
          { type: "finish", outcome: "won" },
          { type: "add", var: "n", value: 99 },
        ],
      },
    ],
  })
  check(g.getSnapshot().variables.n === 0, "an effect after finish does nothing", `n=${g.getSnapshot().variables.n}`)
}

/* -- add clamps at the declared bounds ----------------------------------- */

{
  const g = game({
    variables: { n: { type: "integer", initial: 0, min: 0, max: 10 } },
    rules: [
      {
        id: "r",
        on: { event: "start" },
        do: [
          { type: "add", var: "n", value: 50 },
          { type: "finish", outcome: "won" },
        ],
      },
    ],
  })
  check(g.getSnapshot().variables.n === 10, "add clamps at max rather than overflowing")
}

{
  const g = game({
    variables: { n: { type: "integer", initial: 5, min: 0, max: 10 } },
    rules: [
      {
        id: "r",
        on: { event: "start" },
        do: [
          { type: "add", var: "n", value: -50 },
          { type: "finish", outcome: "won" },
        ],
      },
    ],
  })
  check(g.getSnapshot().variables.n === 0, "and at min going the other way")
}

/* -- any and all --------------------------------------------------------- */

{
  const g = game({
    variables: {
      a: { type: "integer", initial: 1 },
      b: { type: "integer", initial: 9 },
      hit: { type: "boolean", initial: false },
    },
    rules: [
      {
        id: "r",
        on: { event: "start" },
        when: {
          all: [{ var: "a", op: "eq", value: 1 }],
          any: [
            { var: "b", op: "eq", value: 4 },
            { var: "b", op: "gte", value: 9 },
          ],
        },
        do: [
          { type: "set", var: "hit", value: true },
          { type: "finish", outcome: "won" },
        ],
      },
    ],
  })
  check(g.getSnapshot().variables.hit === true, "all and any together: all must hold, one of any must")
}

{
  const g = game({
    variables: { a: { type: "integer", initial: 1 }, hit: { type: "boolean", initial: false } },
    rules: [
      {
        id: "r",
        on: { event: "start" },
        when: { all: [{ var: "a", op: "eq", value: 2 }] },
        do: [{ type: "set", var: "hit", value: true }],
      },
      { id: "e", on: { event: "start" }, do: [{ type: "finish", outcome: "won" }] },
    ],
  })
  check(g.getSnapshot().variables.hit === false, "a condition that fails stops its rule")
}

/* -- Triggers: enter once, exit once, re-enter --------------------------- */

{
  const g = game({
    variables: { enters: { type: "integer", initial: 0 }, exits: { type: "integer", initial: 0 } },
    rules: [
      { id: "in", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "add", var: "enters", value: 1 }] },
      { id: "out", on: { event: "trigger_exit", trigger_id: "pad" }, do: [{ type: "add", var: "exits", value: 1 }] },
      { id: "end", on: { event: "trigger_enter", trigger_id: "far" }, do: [{ type: "finish", outcome: "won" }] },
    ],
  })

  right(g, () => g.getSnapshot().variables.enters === 1)
  check(g.getSnapshot().variables.enters === 1, "entering a trigger fires once")

  // Stay inside it for a while: no second entry.
  for (let i = 0; i < 20; i++) g.step({ directions: { right: true } })
  check(g.getSnapshot().variables.enters === 1, "and does not fire again while inside")

  right(g, () => g.getSnapshot().variables.exits === 1)
  check(g.getSnapshot().variables.exits === 1, "leaving it fires an exit, once")

  for (let i = 0; i < 400; i++) g.step({ directions: { left: true } })
  check(g.getSnapshot().variables.enters === 2, "walking back in fires a second entry", `enters=${g.getSnapshot().variables.enters}`)
}

/* -- Standing on a trigger at the start counts as entering it ------------ */

{
  const g = game({
    entities: [
      {
        id: "player",
        position: [10, 10],
        body: { kind: "dynamic", bounds: [0, 0, 20, 20] },
        controller: { kind: "top_down", speed: 120 },
        visuals: [{ id: "s", kind: "polygon", geometry: { type: "Polygon", coordinates: SQUARE } }],
      },
      { id: "pad", position: [0, 0], trigger: { bounds: [0, 0, 100, 100] } },
    ],
    variables: { enters: { type: "integer", initial: 0 } },
    rules: [
      {
        id: "in",
        on: { event: "trigger_enter", trigger_id: "pad" },
        do: [
          { type: "add", var: "enters", value: 1 },
          { type: "finish", outcome: "won" },
        ],
      },
    ],
  })
  check(g.getSnapshot().variables.enters === 1, "a trigger the player starts inside is entered at tick 0")
}

/* -- The modal: movement stops, and a choice cannot answer instantly ----- */

{
  const g = game({
    dialogs: [{ id: "d", prompt: "Pick", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }],
    variables: { picked: { type: "integer", initial: 0 } },
    rules: [
      { id: "open", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "open_dialog", dialog_id: "d" }] },
      {
        id: "a",
        on: { event: "choice", dialog_id: "d", option_id: "a" },
        do: [
          { type: "add", var: "picked", value: 1 },
          { type: "close_dialog" },
          { type: "finish", outcome: "won" },
        ],
      },
      { id: "b", on: { event: "choice", dialog_id: "d", option_id: "b" }, do: [{ type: "feedback", message: "no" }] },
    ],
  })

  // Walk until one step before the dialog would open, then send the choice in
  // the SAME tick that opens it. It must not be accepted.
  let opened = false
  for (let i = 0; i < 2000 && !opened; i++) {
    const before = g.getSnapshot()
    const after = g.step({ directions: { right: true }, choice: { dialogId: "d", optionId: "a" } })
    if (before.activeDialog === null && after.activeDialog !== null) opened = true
  }
  check(opened, "the dialog opened")
  check(
    g.getSnapshot().variables.picked === 0,
    "a choice arriving on the tick the dialog opened is refused",
    `picked=${g.getSnapshot().variables.picked}`
  )

  const frozen = g.getSnapshot().entities.find((e) => e.id === "player")!.x
  g.step({ directions: { right: true } })
  check(g.getSnapshot().entities.find((e) => e.id === "player")!.x === frozen, "an open dialog stops movement")
  check(g.getSnapshot().tick > 0, "but time keeps passing, so a choice can arrive")

  g.step({ choice: { dialogId: "d", optionId: "a" } })
  check(g.getSnapshot().variables.picked === 1, "and on a later tick the same choice lands")
}

/* -- Determinism --------------------------------------------------------- */

{
  const script: ("up" | "down" | "left" | "right")[] = []
  for (let i = 0; i < 600; i++) {
    script.push((["right", "down", "left", "up"] as const)[(i * 7) % 4])
  }

  const run = () => {
    const g = game({
      variables: { n: { type: "integer", initial: 0 } },
      rules: [
        { id: "in", on: { event: "trigger_enter", trigger_id: "pad" }, do: [{ type: "add", var: "n", value: 1 }] },
        { id: "end", on: { event: "trigger_enter", trigger_id: "far" }, do: [{ type: "finish", outcome: "won" }] },
      ],
    })
    for (const d of script) g.step({ directions: { [d]: true } })
    const p = g.getSnapshot().entities.find((e) => e.id === "player")!
    return `${p.x},${p.y},${g.getSnapshot().variables.n},${g.getSnapshot().tick}`
  }

  const a = run()
  const b = run()
  check(a === b, "600 scripted ticks land in exactly the same place twice", `${a} vs ${b}`)
  check(/^\d+(\.\d+)?,/.test(a), "and the position is exact, not drifting", a)
}

/* -- Diagonals do not go faster ------------------------------------------ */

{
  const straight = game({ rules: [{ id: "e", on: { event: "start" }, do: [{ type: "finish", outcome: "lost" }] }] })
  // That one is over; make two fresh ones to measure.
  const walk = (dirs: Record<string, boolean>, ticks: number) => {
    const g = game({
      variables: { n: { type: "integer", initial: 0 } },
      rules: [{ id: "end", on: { event: "trigger_enter", trigger_id: "far" }, do: [{ type: "finish", outcome: "won" }] }],
    })
    for (let i = 0; i < ticks; i++) g.step({ directions: dirs })
    const p = g.getSnapshot().entities.find((e) => e.id === "player")!
    return Math.hypot(p.x, p.y)
  }
  void straight
  const cardinal = walk({ right: true }, 60)
  const diagonal = walk({ right: true, down: true }, 60)
  const ratio = diagonal / cardinal
  check(Math.abs(ratio - 1) < 0.002, "a diagonal covers the same distance as a straight line", `ratio=${ratio.toFixed(5)}`)

  const cancelled = walk({ left: true, right: true }, 60)
  check(cancelled === 0, "holding two opposite directions stands still")
}

/* -- A snapshot cannot be used to reach inside -------------------------- */

{
  const g = game({
    variables: { n: { type: "integer", initial: 0 } },
    rules: [{ id: "end", on: { event: "trigger_enter", trigger_id: "far" }, do: [{ type: "finish", outcome: "won" }] }],
  })
  const s = g.getSnapshot()
  let threw = false
  try {
    ;(s.variables as Record<string, unknown>).n = 999
  } catch {
    threw = true
  }
  check(threw || g.getSnapshot().variables.n === 0, "writing to a snapshot does not change the game")
}

/* -- A listener that throws does not break the tick --------------------- */

{
  const g = game({
    variables: { n: { type: "integer", initial: 0 } },
    rules: [{ id: "end", on: { event: "trigger_enter", trigger_id: "far" }, do: [{ type: "finish", outcome: "won" }] }],
  })
  let other = 0
  g.subscribe(() => {
    throw new Error("a host blew up")
  })
  g.subscribe(() => {
    other += 1
  })
  g.step({ directions: { right: true } })
  check(other === 1, "one listener throwing does not stop the next")
  check(g.getSnapshot().tick === 1, "and the tick still happened")
}

console.log("")
if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log("The interpreter behaves.")
