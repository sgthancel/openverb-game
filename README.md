# @openverb/game

**Write an `.ov` document. Open it. Play the game.**

A deterministic 2D game runtime for OpenVerb. A game is an ordinary `.ov`
document with `profile: game` — the world, the things in it, the rules that
respond to the player, and the words they read. This package loads one, checks
it, simulates it, and draws it through [`@openverb/motion`][motion], the same
renderer that draws GeoStory films.

The program that runs a game knows nothing about any particular game. It does
not know which answer is right, what the score means, or when it ends. Four
games ship with this package precisely so that claim can be checked: they are
played by the same code, and no two of them are alike.

![A car driving a lap of Night Circuit, passing three checkpoints that turn green](docs/media/night-circuit.svg)

**That is not a screen recording.** It is `examples/night-circuit.ov` played by
this runtime along `examples/night-circuit.route.json`, drawn frame by frame by
the same `drawGame` a browser calls, and written out by `ov-game render`. A
check re-records it on every run and fails if it no longer matches the file in
this repository, so the animation cannot drift away from the game.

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

## The four bundled games

Every one of these is a document. Every clip below was recorded from that
document by `ov-game render`, playing the route that ships beside it.

| | [somewhere-to-sleep.ov](examples/somewhere-to-sleep.ov) | [night-circuit.ov](examples/night-circuit.ov) | [action-terminal.ov](examples/action-terminal.ov) | [collect-and-finish.ov](examples/collect-and-finish.ov) |
|---|---|---|---|---|
| | *Somewhere to Sleep* | *Night Circuit* | *Help the AI Choose* | *Three Coins* |
| what you do | drive a van around a town at night looking for somewhere you are allowed to park | one lap, three checkpoints in order, gravel on the inside line | walk to the terminal that handles a request, then pick the action | collect three coins, then leave by the door |
| uses | two endings, a deadline, boolean guards, dashed road markings | ordered guards, hazards, two endings on one trigger | dialogs, staged guards, swapped text | no dialogs at all, hidden entities, circles |
| proves | a motion story becomes a game without changing the renderer | a game can be about steering and nothing else | navigation and choice are both part of the answer | the engine is not the first game in disguise |

### Somewhere to Sleep

![A van driving a night town, refused at the supermarket, the curb and a private lot, then admitted to a designated site](docs/media/somewhere-to-sleep.svg)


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

### Night Circuit

The other three games are about reading — a terminal asks a question, a sign
refuses you overnight. This one has nothing to read. The only decision in it is
how wide to take a corner, and it is made with a steering input.

Two patches of gravel sit against the infield, exactly where the tempting line
goes. Clipping both ends the lap. The point is that the inside line is *really
quicker* — **512 ticks against the clean lap's 593**, asserted in the checks —
so the gravel is a trade and not a punishment. A hazard nobody would ever drive
into is decoration, and the check fails if it becomes one.

### Help the AI Choose

![Walking between three terminals and answering a question about which action creates a folder](docs/media/action-terminal.svg)

Makes **where you walk** part of the question: three terminals in three bays,
and choosing the wrong bay is already a wrong answer. A quiz with a walk
attached would not have tested anything about a game engine.

Every action identifier in it is invented and prefixed `demo.`. Nothing
executes, nothing is created and nothing is sent.

### Three Coins

![Collecting three coins from the corners of a room, then leaving by a door that unlocks](docs/media/collect-and-finish.svg)

No dialogs, no stages, nothing to read. The whole game is where you walk, and
it exists so that the engine cannot quietly be the first game in disguise.

## Running it

```sh
ov-game validate examples/somewhere-to-sleep.ov
ov-game inspect  examples/somewhere-to-sleep.ov
ov-game simulate examples/somewhere-to-sleep.ov --script examples/somewhere-to-sleep.route.json
ov-game render   examples/night-circuit.ov out.svg --script examples/night-circuit.route.json
ov-game brief            # hand this to whatever writes your documents
ov-game capabilities     # what this version runs, and what it ignores
```

For the browser demonstration:

```sh
npm run demo:build
```

Then open `examples/browser/index.html` — double-clicking it is enough. All
four games are inlined into the bundle and it is a classic script, so there is
no fetch to be blocked and no server to start. (It shipped once as an ES
module, which a browser refuses to load from a `file://` page: the heading
rendered, the dropdown was empty, and the only explanation was in a console
nobody had open. `npm run check:demo` exists so that cannot happen again.)

## Putting a game in your own README

```sh
ov-game render my-game.ov docs/media/my-game.svg --script my-game.route.json \
  --fps 8 --width 720 --precision 0
```

Then reference it with a **relative path**, which is what makes one file work
in both places:

```md
![my game](docs/media/my-game.svg)
```

Both sites end up fetching the same bytes from `raw.githubusercontent.com`:
GitHub rewrites the path to `/<owner>/<repo>/raw/<branch>/<path>`, which
redirects there, and npm rewrites it to
`raw.githubusercontent.com/<your repo>/HEAD/<path>`. That response is
`Content-Type: image/svg+xml` under
`Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`.

So neither will run a script, and the output contains none: it is a flipbook of
`<use>` elements switched by SMIL `<animate>`, which is markup rather than code.
Nothing is fetched at play time either — no webfont, no image, no stylesheet —
because under `default-src 'none'` nothing could be.

Three things worth knowing:

- **A route is required.** `simulate` will fall back to a sweep that wanders
  the room until something happens, which is a fine way to find an unreachable
  trigger and not something anybody should publish. `render` refuses.
- **It pauses on dialogs** for `--dwell` ticks, one second by default, so they
  can be read. At eight frames a second the sampler otherwise steps straight
  over a dialog that was answered two ticks after it opened — the first
  recording of the parking game captured none of its four conversations. The
  extra ticks cannot change the outcome: an open dialog freezes movement, so no
  trigger edge can be crossed, and there is no `tick` event for a rule to fire
  on.
- **The scenery is drawn once.** A naive flipbook needs one `<use>` per element
  per frame; this hoists the run of elements common to every frame out of the
  switched groups, which is the difference between 515 KB and 280 KB on the
  parking game. It is order-preserving by construction and every frame is
  reconstructed and compared before the file is written.

Commit the SVG. `npm run media` re-records the ones in this repository, and
`npm run check:record` fails if a game changed and its recording did not.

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

## Not in 0.2.0

Replay and verification, more than one moving body, gravity, multiple rooms,
scrolling worlds, images, sound, multiplayer, a visual editor. Nothing here
executes a real OpenVerb action and nothing reaches the network.

**Nothing moves on its own.** Worth stating plainly, because it rules out a
whole genre rather than one feature. There is no `tick` event, no `move`
effect, and no event for a key being pressed — input reaches the game only
through the one controlled body, and only while a direction is held. So a
Snake, an endless runner, a chasing enemy or anything else that advances by
itself cannot be written as a document today, however the rules are arranged.
Three things would have to arrive together: a `tick` event, a `move` effect,
and an input event a rule can read. The first two are already named `run: false`
in [the capability registry](src/capabilities.ts), so `ov-game validate` refuses
them by name rather than ignoring them. The third does not exist even as a
refusal, which is the honest measure of how far off it is: it is not a missing
implementation, it is a missing idea about how input reaches the rules.

## Checks

```sh
npm run check
```

Builds, then: the capability registry against the runtime, collisions against
tunnelling and corner slides, the interpreter against ordering and determinism,
the validator against every refusal, all four games played to their endings
(including both endings of two of them), the Motion adapter drawing real
frames, every README animation re-recorded and compared byte for byte with the
committed file, the demonstration page against being openable from disk, and
the tarball against what the README promises.

## Licence

MIT. All four example games are original. *Somewhere to Sleep* adapts a
GeoGazette motion story by the same author. The flipbook assembly in
`src/record.ts` is a port of the one in `@openverb/motion`'s own
`scripts/export-svg-animation.mjs`, which does the same job for a film.

[motion]: https://www.npmjs.com/package/@openverb/motion
