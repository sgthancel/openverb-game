/**
 * What to tell a model that is about to write a game.
 *
 * WHY THIS IS IN THE PACKAGE AND NOT IN AN APP. On the GeoStory side the
 * equivalent brief lived in the host, and for months the models writing
 * documents had nothing to read: they wrote against whatever the examples
 * happened to show, which meant nothing newer than two versions back, and the
 * documents came out using vocabulary the renderer had quietly stopped or
 * never started honouring. The fix was to generate the brief from the
 * capability registry so it could not describe a feature that did not work.
 * Generating it here means a host gets it for free and cannot ship a stale
 * copy, because there is no copy.
 *
 * Everything below that lists vocabulary reads `CAPABILITIES`. If an effect is
 * added to the interpreter and the registry, it appears here. If one is
 * removed, it stops appearing. Nothing in this file names a capability by
 * hand, which is the only way a document of this kind stays true.
 */

import {
  CAPABILITIES,
  COMPARISON_CAPABILITIES,
  COMPONENT_CAPABILITIES,
  EFFECT_CAPABILITIES,
  EVENT_CAPABILITIES,
  STYLE_CAPABILITIES,
  VARIABLE_CAPABILITIES,
  VISUAL_CAPABILITIES,
  type Capability,
} from "./capabilities"
import { LIMITS, TICK_RATE } from "./schema"

function vocabulary(title: string, list: readonly Capability[]): string {
  const working = list.filter((e) => e.run).map((e) => e.name)
  let out = `${title}: ${working.join(", ")}`
  for (const entry of list) {
    if (entry.run) continue
    out += `\n  NOT RUN — ${entry.name}: ${entry.note ?? "This runtime does not do it."}`
  }
  return out
}

/** A complete, valid, playable game. Short on purpose. */
const WORKED_EXAMPLE = `name: one-room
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
`

export interface BriefOptions {
  /** Where a host serves this from, named so the reader can fetch it again. */
  origin?: string
}

/** The whole brief, as plain text. */
export function authoringBrief(options: BriefOptions = {}): string {
  const where = options.origin ? `\nServed from ${options.origin}.\n` : "\n"

  return `WRITING AN OPENVERB GAME DOCUMENT
=================================
@openverb/game installed here: ${CAPABILITIES.version}
Drawing through @openverb/motion: ${CAPABILITIES.renderer}
${where}
This is generated from the runtime's own capability registry, so it cannot
describe something that does not work. Where it says a thing is NOT RUN, that
thing is accepted by the schema and ignored by the runtime — writing it will
produce a document that validates and does nothing.

WHAT A GAME IS
--------------
An ordinary .ov document with \`profile: game\`. The document holds the world,
the entities, the rules and the words. The program that runs it knows none of
those things: it does not know which answer is right, what the score should be,
or when the game ends. If you leave a rule out, nothing supplies it.

A GeoStory is a different profile and is not read by this parser.

REQUIRED AT THE TOP LEVEL
-------------------------
${["name", "version", "profile", "game", "world", "settings", "entities"].join(", ")}

\`rules\`, \`variables\`, \`dialogs\` and \`attribution\` are optional, but a
document with no rule that finishes is refused: see THE TRAPS.

COORDINATES
-----------
Logical world units. +x right, +y down, origin top-left. NOT degrees and NOT
percentages — the renderer converts to percentages itself, and a document never
mentions one.

The world must be 16:9. Canvas space is percentages of the host's frame, so a
4:3 world does not letterbox into a 16:9 frame, it stretches, and nothing
reports it. 960×540 is the usual size.

An entity has a \`position\`, which is its anchor. Everything belonging to it —
its shapes, its body, its trigger — is written relative to that anchor, so
moving the entity moves all of them. \`bounds\` is
\`[offsetX, offsetY, width, height]\`.

VOCABULARY
----------
${vocabulary("Events a rule can listen for", EVENT_CAPABILITIES)}

${vocabulary("Effects a rule can apply", EFFECT_CAPABILITIES)}

${vocabulary("Comparisons", COMPARISON_CAPABILITIES)}

${vocabulary("Variable types", VARIABLE_CAPABILITIES)}

${vocabulary("Entity components", COMPONENT_CAPABILITIES)}

${vocabulary("Shapes", VISUAL_CAPABILITIES)}

${vocabulary("Style keys", STYLE_CAPABILITIES)}

THE TRAPS
---------
These are the five ways a document that looks right does the wrong thing. They
are listed because each one has actually happened.

1. A GAME WITH NO ENDING. If no rule anywhere has a \`finish\` effect, the
   document is refused — not warned about, refused. Every other check can pass
   while this is true, and the only symptom is a player wandering a room
   forever. Decide how the game ends before you write the room.

2. A POLYGON IS AN ARRAY OF RINGS. \`coordinates: [[[x, y], ...]]\`, with the
   last point repeating the first. One ring written as a bare list of points —
   \`[[x, y], ...]\` — is the single commonest way to lose a shape. The ring
   must be closed; an unclosed ring is an error naming both ends.

3. AN OPTION NOBODY ANSWERS. A dialog option with no matching
   \`on: { event: choice, ... }\` rule can be picked and does nothing at all.
   The player gets no feedback and no progress, and concludes the game is
   broken. Every option needs a rule, including the wrong answers — especially
   the wrong answers, because that is where the teaching is.

4. A GUARD AGAINST SCORING TWICE. Walking out of a trigger and back in fires
   \`trigger_enter\` again. The runtime does not remember that you were already
   rewarded; nothing does, unless the document does. Set a variable and test it
   in \`when\`, or the player can farm the same plate forever.

5. A TRIGGER THIN ENOUGH TO STEP OVER. The player moves a fixed distance each
   tick and triggers are tested where the tick ended, so a trigger narrower
   than one step can be crossed without firing. At ${TICK_RATE} ticks and 180
   units a second that step is 3 units — make a trigger at least twice that on
   its narrow side. This is reported as a warning rather than an error, because
   whether it fires depends on where the player started.

SCALE
-----
Caps, enforced at validation: ${LIMITS.entities} entities, ${LIMITS.visuals} shapes in all,
${LIMITS.rules} rules, ${LIMITS.dialogs} dialogs of ${LIMITS.options} options, ${LIMITS.variables} variables,
${LIMITS.ringVertices} points in a ring, ${Math.round(LIMITS.sourceBytes / 1024)} KiB of source.

Exceeding one is an error that names the number, not a silent truncation.

A COMPLETE WORKED EXAMPLE
-------------------------
Valid, playable, and finishable. Everything in it runs.

${WORKED_EXAMPLE}
CHECKING YOUR WORK
------------------
Do not guess whether a document is right. Run it:

  ov-game validate game.ov        every error and warning, with field paths
  ov-game inspect game.ov         what it contains and what vocabulary it uses
  ov-game simulate game.ov        play it headlessly and report the outcome

\`simulate\` is the one that matters. A document can validate and still be
impossible to finish; simulate walks it and tells you whether it ended.
`
}
