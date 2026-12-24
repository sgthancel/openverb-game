/**
 * The collision solver, against the cases that break the naive one.
 *
 * The case that matters most is tunnelling. A step-and-push solver passes
 * every other test here and fails that one only when the step is larger than
 * the wall, which on a slow frame is every solver - so it is checked with a
 * step far larger than the wall rather than a realistic one.
 */

import { overlapping, resolve } from "../dist/collide.js"
import { boxOf, overlaps, toMilli } from "../dist/world.js"

let failures = 0
const check = (ok: boolean, what: string, detail = "") => {
  if (ok) console.log(`  ok   ${what}`)
  else {
    console.error(`  FAIL ${what}${detail ? ` — ${detail}` : ""}`)
    failures += 1
  }
}

const world = { widthMilli: toMilli(960), heightMilli: toMilli(540) }
const u = toMilli

/** A 28-unit player at (x, y). */
const player = (x: number, y: number) => boxOf(u(x), u(y), u(28), u(28))
const wall = (id: string, x: number, y: number, w: number, h: number) => ({
  id,
  box: boxOf(u(x), u(y), u(w), u(h)),
})

/* -- Stopping ----------------------------------------------------------- */

{
  const walls = [wall("w", 200, 0, 20, 400)]
  const r = resolve(player(100, 100), u(500), 0, walls, world)
  check(r.box.right === u(200), "a long step stops flush against a wall", `right=${r.box.right}`)
  check(r.blockedBy.includes("w"), "and reports what stopped it")
  check(!overlaps(r.box, walls[0].box), "and is not overlapping it afterwards")
}

{
  // The one a step-and-push solver gets wrong: a 2-unit wall and a 500-unit
  // step. Nothing is checked at the moment of contact, because there is no
  // moment of contact - the box is either side of it.
  const thin = [wall("thin", 400, 0, 2, 540)]
  const r = resolve(player(100, 100), u(500), 0, thin, world)
  check(r.box.right === u(400), "a thin wall is not tunnelled through", `right=${r.box.right}`)
}

{
  const walls = [wall("w", 200, 0, 20, 400)]
  const r = resolve(player(248, 100), u(-500), 0, walls, world)
  check(r.box.left === u(220), "moving left stops on the far face", `left=${r.box.left}`)
}

{
  const walls = [wall("w", 0, 300, 960, 20)]
  const r = resolve(player(100, 100), 0, u(500), walls, world)
  check(r.box.bottom === u(300), "moving down stops on the top face")
}

{
  const walls = [wall("w", 0, 100, 960, 20)]
  const r = resolve(player(100, 200), 0, u(-500), walls, world)
  check(r.box.top === u(120), "moving up stops on the bottom face")
}

/* -- Touching is not overlapping ---------------------------------------- */

{
  const walls = [wall("w", 200, 0, 20, 400)]
  const resting = resolve(player(100, 100), u(500), 0, walls, world)
  const again = resolve(resting.box, u(10), 0, walls, world)
  check(again.dx === 0, "a box resting against a wall can still try to move")
  const away = resolve(resting.box, u(-10), 0, walls, world)
  check(away.dx === u(-10), "and moves freely away from it", `dx=${away.dx}`)
}

/* -- The corner slide ---------------------------------------------------- */

{
  // Pushed diagonally into a vertical wall: x is blocked, y keeps going. Not
  // stuck, which is what a solver that abandons the whole move would do.
  const walls = [wall("w", 200, 0, 20, 400)]
  const r = resolve(player(170, 100), u(30), u(30), walls, world)
  check(r.dx === u(2), "into a wall, the blocked axis stops short", `dx=${r.dx}`)
  check(r.dy === u(30), "and the free axis keeps its whole step", `dy=${r.dy}`)
}

/* -- The world's edges --------------------------------------------------- */

{
  const r = resolve(player(900, 100), u(500), 0, [], world)
  check(r.box.right === world.widthMilli, "the east edge clamps")
  const l = resolve(player(10, 100), u(-500), 0, [], world)
  check(l.box.left === 0, "the west edge clamps")
  const d = resolve(player(100, 500), 0, u(500), [], world)
  check(d.box.bottom === world.heightMilli, "the south edge clamps")
  const up = resolve(player(100, 10), 0, u(-500), [], world)
  check(up.box.top === 0, "the north edge clamps")
}

/* -- Which obstacle, when several are in the way ------------------------- */

{
  const walls = [wall("far", 600, 0, 20, 540), wall("near", 300, 0, 20, 540)]
  const r = resolve(player(100, 100), u(900), 0, walls, world)
  check(r.box.right === u(300), "the nearest obstacle is the one that stops it")
  check(r.blockedBy[0] === "near", "and it is the one reported", r.blockedBy.join(","))
}

{
  // Not overlapping on the other axis means it cannot be in the way at all,
  // however close it looks on this one.
  const walls = [wall("above", 200, 0, 20, 50)]
  const r = resolve(player(100, 200), u(400), 0, walls, world)
  check(r.dx === u(400), "an obstacle on another row is not in the way", `dx=${r.dx}`)
}

/* -- Triggers ------------------------------------------------------------ */

{
  const triggers = [wall("t", 200, 200, 100, 100)]
  check(overlapping(player(250, 250), triggers).has("t"), "a box inside a trigger is inside it")
  check(!overlapping(player(100, 100), triggers).has("t"), "and outside it when it is outside")
  // Edge-touching: the box's right edge is exactly the trigger's left.
  check(
    !overlapping(player(172, 250), triggers).has("t"),
    "touching a trigger's edge is not entering it"
  )
  check(overlapping(player(173, 250), triggers).has("t"), "one unit further in, it is")
}

console.log("")
if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log("Collisions behave.")
