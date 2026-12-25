# @openverb/game

**Write an `.ov` document. Open it. Play the game.**

A deterministic 2D game runtime for OpenVerb. A game is an ordinary `.ov`
document with `profile: game` — the world, the things in it, the rules that
respond to the player, and the words they read. This package loads one, checks
it, simulates it, and draws it through [`@openverb/motion`][motion], the same
renderer that draws GeoStory films.

The program that runs a game knows nothing about any particular game. It does
not know which answer is right, what the score means, or when it ends. Two
games ship with this package precisely so that claim can be checked: they are
played by the same code, and the second is as unlike the first as it could be
made.

```sh
npm install @openverb/game
```

## Where this came from

GeoGazette's *Homelessness and Parking* is a `.ov` motion story: a fictional
town, drawn as **368 vector annotations with 127 animation tweens across ten
scenes**, all of it in canvas space with no map underneath. Watching cars
follow roads between buildings, the obvious question was what was actually
missing. Not the graphics — those were already a 2D world. What was missing was
a player.

So this adds the missing half: input, collisions, state, rules. The drawing
stays where it was.

## What it looks like

```yaml
name: one-room
version: 1.0.0
profile: game
game:
  title: One Room
world: { width: 960, height: 540, background: "#101D2B" }
settings: { player_id: player }
entities:
  - id: player
    position: [80, 240]
    z: 2
    body: { kind: dynamic, bounds: [0, 0, 28, 28] }
    controller: { kind: top_down, speed: 180 }
    visuals:
      - id: avatar
        kind: polygon
        geometry:
          type: Polygon
          coordinates: [[[0, 0], [28, 0], [28, 28], [0, 28], [0, 0]]]
        style: { color: "#FFC56C", fill_color: "#FFC56C", fill_opacity: 1 }
  - id: plate
    position: [720, 220]
    trigger: { bounds: [0, 0, 116, 96] }
    visuals:
      - id: pad
        kind: polygon
        geometry:
          type: Polygon
          coordinates: [[[0, 0], [116, 0], [116, 96], [0, 96], [0, 0]]]
        style: { color: "#6CD3C1", fill_color: "#22574E", fill_opacity: 1 }
rules:
  - id: done
    on: { event: trigger_enter, trigger_id: plate }
    do:
      - { type: finish, outcome: won, message: "That is the whole game." }
```

```ts
import { loadGame } from "@openverb/game"

const { runtime, findings } = loadGame(source)
if (!runtime) throw new Error(findings.map((f) => f.message).join("\n"))

runtime.step({ directions: { right: true } })
runtime.getSnapshot() // tick, status, variables, entities, activeDialog, feedback
```

In a browser:

```ts
import { mountGame } from "@openverb/game/browser"

const game = mountGame(document.getElementById("game")!, { source })
// game.pause(), game.restart(), game.dispose()
```

## The three bundled games

| | [somewhere-to-sleep.ov](examples/somewhere-to-sleep.ov) | [action-terminal.ov](examples/action-terminal.ov) | [collect-and-finish.ov](examples/collect-and-finish.ov) |
|---|---|---|---|
| | *Somewhere to Sleep* | *Help the AI Choose* | *Three Coins* |
| what you do | drive a van around a town at night looking for somewhere you are allowed to park | walk to the terminal that handles a request, then pick the action | collect three coins, then leave by the door |
| uses | two endings, a deadline, boolean guards, dashed road markings | dialogs, staged guards, swapped text | no dialogs at all, hidden entities, circles |
| proves | a motion story becomes a game without changing the renderer | navigation and choice are both part of the answer | the engine is not the first game in disguise |

### Somewhere to Sleep

Adapted from the GeoGazette motion story *Homelessness and Parking: The Search
for Somewhere to Sleep* — ten scenes, 368 annotations, no map tiles. The story
already drew this town; the game hands you the wheel.

Its scoring is the story's own arithmetic. Scene six totals the cost of
looking as **"Market 15 · Curb 10 · Private 20"**, and those are the minutes
charged here, on arrival, because the time is spent whether or not you try to
sleep. Minutes are the only number. Nothing is scored as points.

Its win condition is the story's thesis. Scene seven shows a designated site
with clear conditions and the instruction **"Do not arrive on an assumption."**
So the safe lot turns you away until you have been to the service centre and
been assigned a space. The first instinct is to drive straight to the one place
that sounds welcoming; being refused there is the lesson, and it is a mechanic
rather than a caption. Spend too long learning it and the gate closes at
eleven — which is the second ending.

A fictional town. Not a real parking map, and not parking advice.

### Help the AI Choose

Makes **where you walk** part of the question: three terminals in three bays,
and choosing the wrong bay is already a wrong answer. A quiz with a walk
attached would not have tested anything about a game engine.

Every action identifier in it is invented and prefixed `demo.`. Nothing
executes, nothing is created and nothing is sent.

## Running it

```sh
ov-game validate examples/somewhere-to-sleep.ov
ov-game inspect  examples/somewhere-to-sleep.ov
ov-game simulate examples/somewhere-to-sleep.ov --script examples/somewhere-to-sleep.route.json
ov-game brief            # hand this to whatever writes your documents
ov-game capabilities     # what this version runs, and what it ignores
```

For the browser demonstration:

```sh
npm run demo:build
```

Then open `examples/browser/index.html` — double-clicking it is enough. Both
games are inlined into the bundle and it is a classic script, so there is no
fetch to be blocked and no server to start. (It shipped once as an ES module,
which a browser refuses to load from a `file://` page: the heading rendered,
the dropdown was empty, and the only explanation was in a console nobody had
open. `npm run check:demo` exists so that cannot happen again.)

## Four decisions worth knowing about

**The runtime has no clock.** Nothing advances except a caller asking for a
tick. The browser host converts elapsed time into whole ticks; a test steps it
by hand. The same inputs produce the same game in a browser and in CI.

**Positions are integers.** Thousandths of a logical unit, everywhere inside
the simulation. There is no replay or hashing in 0.1.0 — but the decision that
makes replay possible later is the decision about how a position is stored, and
that one cannot be deferred without a rewrite.

**The renderer is called directly.** Not through a synthetic document per
frame. `drawAnnotations` and `drawAnnotationLabels` are public in Motion, both
are synchronous, and both take `project: null` because canvas annotations need
no camera. So drawing a game frame is a coordinate conversion and two function
calls, with nothing to await and nothing to cancel.

**Capabilities are a registry, checked both ways.** [`src/capabilities.ts`](src/capabilities.ts)
lists every event, effect, comparison, shape and style key, each marked with
whether this version actually runs it. `docs/AUTHORING.md`, the JSON Schema and
`ov-game brief` are all generated from it, and `npm run check:capabilities`
asserts that everything marked `run: true` is reachable and everything marked
`run: false` is refused. This is here on the first commit rather than after the
first bug because the other half of this ecosystem learned it the hard way —
`kind: image` was listed as drawn and drew nothing for months.

## What it refuses

A document with no rule that ever finishes is **refused, not warned about**. A
game that cannot be completed passes every other check: the schema is fine, the
references resolve, the geometry is closed, and the only symptom is a player
wandering a room forever.

Also refused: YAML aliases, custom tags, prototype keys, two things that can
move, a player standing inside a wall, a polygon written as a bare list of
points, comparing an integer against a string, and a world that is not 16:9
(canvas space is percentages of the host's frame, so anything else stretches
rather than letterboxing).

Warnings — an unused variable, a dialog nothing opens, an option no rule
answers, a trigger thin enough to be stepped over — report and let the game
run.

## Not in 0.1.0

Replay and verification, more than one moving body, gravity, multiple rooms,
scrolling worlds, images, sound, multiplayer, a visual editor. Nothing here
executes a real OpenVerb action and nothing reaches the network.

## Checks

```sh
npm run check
```

Builds, then: the capability registry against the runtime, collisions against
tunnelling and corner slides, the interpreter against ordering and determinism,
the validator against every refusal, all three games played to their endings
(including both endings of the third), the Motion adapter drawing real frames,
the demonstration page against being openable from disk, and the tarball
against what the README promises.

## Licence

MIT. All three example games are original. *Somewhere to Sleep* adapts a
GeoGazette motion story by the same author.

[motion]: https://www.npmjs.com/package/@openverb/motion
