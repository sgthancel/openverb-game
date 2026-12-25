<!--
  GENERATED FILE. Do not edit.

  Written by scripts/build-authoring-reference.mts from the capability
  registry in src/capabilities.ts. Edit the registry, or the brief in
  src/brief.ts, and run `npm run docs:authoring`.

  `npm run check:docs` fails if this file and the registry disagree.
-->

# Authoring an OpenVerb game document

```
@openverb/game  0.2.0
@openverb/motion 0.8.0  (the renderer underneath)
```

This is the same text `ov-game brief` prints and `authoringBrief()` returns.
It is meant to be handed to whatever writes your documents, person or model
alike.

```text
WRITING AN OPENVERB GAME DOCUMENT
=================================
@openverb/game installed here: 0.2.0
Drawing through @openverb/motion: 0.8.0


This is generated from the runtime's own capability registry, so it cannot
describe something that does not work. Where it says a thing is NOT RUN, that
thing is accepted by the schema and ignored by the runtime — writing it will
produce a document that validates and does nothing.

WHAT A GAME IS
--------------
An ordinary .ov document with `profile: game`. The document holds the world,
the entities, the rules and the words. The program that runs it knows none of
those things: it does not know which answer is right, what the score should be,
or when the game ends. If you leave a rule out, nothing supplies it.

A GeoStory is a different profile and is not read by this parser.

REQUIRED AT THE TOP LEVEL
-------------------------
name, version, profile, game, world, settings, entities

`rules`, `variables`, `dialogs` and `attribution` are optional, but a
document with no rule that finishes is refused: see THE TRAPS.

COORDINATES
-----------
Logical world units. +x right, +y down, origin top-left. NOT degrees and NOT
percentages — the renderer converts to percentages itself, and a document never
mentions one.

The world must be 16:9. Canvas space is percentages of the host's frame, so a
4:3 world does not letterbox into a 16:9 frame, it stretches, and nothing
reports it. 960×540 is the usual size.

An entity has a `position`, which is its anchor. Everything belonging to it —
its shapes, its body, its trigger — is written relative to that anchor, so
moving the entity moves all of them. `bounds` is
`[offsetX, offsetY, width, height]`.

VOCABULARY
----------
Events a rule can listen for: start, trigger_enter, trigger_exit, choice
  NOT RUN — tick: This runtime fires no per-tick rule. A rule that should run continuously has no event to hang off in 0.1.0; drive it from a trigger instead.
  NOT RUN — collide: Running into a solid emits no event. Put a trigger over the obstacle to notice the player arriving at it.

Effects a rule can apply: set, add, open_dialog, close_dialog, feedback, show, hide, finish
  NOT RUN — move: Nothing but the player controller moves an entity in 0.1.0. A thing that should travel is a visual change, which this runtime does not animate; show and hide two entities instead.
  NOT RUN — play_sound: This runtime is silent. There is no audio path, and a document asking for one is not told it was ignored anywhere but here.

Comparisons: eq, ne, lt, lte, gt, gte

Variable types: integer, boolean, string
  NOT RUN — number: Fractional variables are refused on purpose: the simulation stores whole numbers so that two runs of the same input agree. Scale the value and use an integer.
  NOT RUN — list: There is no collection type. Use one variable per thing you are counting.

Entity components: body.solid, body.dynamic, trigger, controller.top_down, hidden
  NOT RUN — body.kinematic: There are no moving obstacles. Only the single dynamic body moves, and only the player drives it.
  NOT RUN — controller.platformer: There is no gravity and no jumping. The only controller is top-down, eight directions, constant speed.

Shapes: polygon, line, text, circle, marker
  NOT RUN — image: Neither this runtime nor the renderer under it draws a picture. The whole visual vocabulary is vector.
  NOT RUN — chart: A chart reads a data series off a GeoStory annotation, which an entity visual is not. Draw the bars as polygons if a game needs them.
  NOT RUN — actor: Motion's figure drawing is posed from fields the adapter does not emit. A character here is whatever polygons you give it.

Style keys: color, fill_color, fill_opacity, weight, dash

THE TRAPS
---------
These are the five ways a document that looks right does the wrong thing. They
are listed because each one has actually happened.

1. A GAME WITH NO ENDING. If no rule anywhere has a `finish` effect, the
   document is refused — not warned about, refused. Every other check can pass
   while this is true, and the only symptom is a player wandering a room
   forever. Decide how the game ends before you write the room.

2. A POLYGON IS AN ARRAY OF RINGS. `coordinates: [[[x, y], ...]]`, with the
   last point repeating the first. One ring written as a bare list of points —
   `[[x, y], ...]` — is the single commonest way to lose a shape. The ring
   must be closed; an unclosed ring is an error naming both ends.

3. AN OPTION NOBODY ANSWERS. A dialog option with no matching
   `on: { event: choice, ... }` rule can be picked and does nothing at all.
   The player gets no feedback and no progress, and concludes the game is
   broken. Every option needs a rule, including the wrong answers — especially
   the wrong answers, because that is where the teaching is.

4. A GUARD AGAINST SCORING TWICE. Walking out of a trigger and back in fires
   `trigger_enter` again. The runtime does not remember that you were already
   rewarded; nothing does, unless the document does. Set a variable and test it
   in `when`, or the player can farm the same plate forever.

5. A TRIGGER THIN ENOUGH TO STEP OVER. The player moves a fixed distance each
   tick and triggers are tested where the tick ended, so a trigger narrower
   than one step can be crossed without firing. At 60 ticks and 180
   units a second that step is 3 units — make a trigger at least twice that on
   its narrow side. This is reported as a warning rather than an error, because
   whether it fires depends on where the player started.

SCALE
-----
Caps, enforced at validation: 128 entities, 512 shapes in all,
256 rules, 16 dialogs of 8 options, 64 variables,
256 points in a ring, 512 KiB of source.

Exceeding one is an error that names the number, not a silent truncation.

A COMPLETE WORKED EXAMPLE
-------------------------
Valid, playable, and finishable. Everything in it runs.

name: one-room
version: 1.0.0
profile: game
game:
  title: One Room
  description: Walk to the plate and the game is over.
  instructions: Arrows or WASD to move.
world:
  width: 960
  height: 540
  background: "#101D2B"
settings:
  player_id: player
variables:
  score:
    type: integer
    initial: 0
    min: 0
    max: 100
entities:
  - id: player
    position: [80, 240]
    z: 2
    body:
      kind: dynamic
      bounds: [0, 0, 28, 28]
    controller:
      kind: top_down
      speed: 180
    visuals:
      - id: avatar
        kind: polygon
        geometry:
          type: Polygon
          coordinates: [[[0, 0], [28, 0], [28, 28], [0, 28], [0, 0]]]
        style: { color: "#FFC56C", fill_color: "#FFC56C", fill_opacity: 1 }
  - id: wall
    position: [350, 0]
    body:
      kind: solid
      bounds: [0, 0, 36, 240]
    visuals:
      - id: shape
        kind: polygon
        geometry:
          type: Polygon
          coordinates: [[[0, 0], [36, 0], [36, 240], [0, 240], [0, 0]]]
        style: { color: "#5C7785", fill_color: "#394E5A", fill_opacity: 1 }
  - id: plate
    position: [720, 220]
    z: 1
    trigger:
      bounds: [0, 0, 116, 96]
    visuals:
      - id: pad
        kind: polygon
        geometry:
          type: Polygon
          coordinates: [[[0, 0], [116, 0], [116, 96], [0, 96], [0, 0]]]
        style: { color: "#6CD3C1", fill_color: "#22574E", fill_opacity: 1 }
      - id: name
        kind: text
        label: EXIT
        emphasis: caption
        geometry:
          type: Point
          coordinates: [58, 48]
rules:
  - id: reach-the-plate
    on: { event: trigger_enter, trigger_id: plate }
    do:
      - { type: add, var: score, value: 100 }
      - { type: finish, outcome: won, message: "That is the whole game." }
attribution:
  - Original example.

CHECKING YOUR WORK
------------------
Do not guess whether a document is right. Run it:

  ov-game validate game.ov        every error and warning, with field paths
  ov-game inspect game.ov         what it contains and what vocabulary it uses
  ov-game simulate game.ov        play it headlessly and report the outcome

`simulate` is the one that matters. A document can validate and still be
impossible to finish; simulate walks it and tells you whether it ended.

```
