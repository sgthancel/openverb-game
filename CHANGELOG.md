# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-25

Gameplay you can see without installing anything: a game plays in the README.

### Added

- **`ov-game render <doc.ov> <out.svg> --script route.json`** — records a route
  as one animated SVG that plays on both GitHub and npm from the same relative
  path. Both sites resolve it to the same bytes on `raw.githubusercontent.com`,
  served as `image/svg+xml` under
  `default-src 'none'; style-src 'unsafe-inline'; sandbox`. The output contains
  no `<script>` and fetches nothing, because under that policy neither would
  work. The flipbook assembly is a port of
  the one in `@openverb/motion`'s `scripts/export-svg-animation.mjs`; what is
  new here is stepping a simulation and drawing a heads-up display, neither of
  which a film has.

- **`recordRoute` and `routeTicks`**, exported from the package root. The
  recorder takes a canvas factory rather than importing one, so the module
  stays loadable in a browser.

- **A heads-up display in recordings.** In a browser the score, feedback and
  dialogs are DOM beside the canvas, because that is how they get to be
  selectable text and a real focus ring. An SVG in a README has no DOM beside
  it, so these are drawn into the frame — otherwise a reader watches a
  rectangle slide about with no sign that anything is being decided.

- **A fourth game, `examples/night-circuit.ov`.** One lap, three checkpoints in
  order, and two patches of gravel on the inside line. The first of the four
  with nothing to read in it: the only decision is how wide to take a corner.
  The inside line is genuinely quicker — 512 ticks against 593 — and loses, and
  both halves of that are asserted, because a hazard nobody would drive into is
  decoration.

- **`npm run check:record`** — re-records every shipped animation and compares
  it byte for byte with the committed file. A committed SVG is a build output
  in the repository and nothing about editing a game forces anybody to refresh
  it, so a README showing a game as it played three versions ago was the
  obvious way for this to rot. `npm run media` rewrites them.

### Changed

- `simulate` and `render` now flatten a `.route.json` through one shared
  `routeTicks`. They each had their own loop over the same file, which was two
  chances to disagree about what a route meant.

- Recording pauses on an open dialog for `--dwell` ticks (one second by
  default). At eight frames a second the sampler stepped straight over dialogs
  answered two ticks after opening, and the first recording of the parking game
  captured none of its four conversations. The extra ticks cannot change the
  outcome: a dialog freezes movement, so no trigger edge can be crossed, and
  there is no `tick` event for a rule to fire on.

### Fixed

- `prepublishOnly` runs the full check chain. It ran `npm run build` alone when
  0.1.0 was published, so the gate described in that release did not exist.

## [0.1.0] - 2026-12-24

First release. A game is an `.ov` document, and this plays it.

### Added

- **The `game` profile** — world, entities, variables, dialogs and rules, with
  a JSON Schema generated from the capability registry. Coordinates are logical
  world units, not degrees and not percentages; the renderer is handed
  percentages at the boundary and a document never mentions one.

- **A deterministic runtime.** Fixed 60-tick steps, driven only by a caller
  asking for one — no clock, no `Date.now`, no randomness. Positions are
  integers in thousandths of a unit, so two runs of the same input land in the
  same place. Replay and hashing are deliberately absent, but the decision that
  makes them possible later is how a position is stored, and that one could not
  be deferred.

- **Swept AABB collisions.** A step larger than a wall does not pass through
  it, which the naive move-then-push solver gets wrong only on the frame the
  browser was busy. X then Y, documented, which is what produces the corner
  slide. Boxes are half-open, so resting against a wall is not being inside it.

- **A closed rule interpreter** — four events, six comparisons, eight effects,
  and no expression language, no `eval`, no way out. Events, then rules in
  document order, then effects in listed order; a later rule sees what an
  earlier one did in the same tick.

- **A Motion adapter** that calls `drawAnnotations` and `drawAnnotationLabels`
  directly. Both are public, both synchronous, both take `project: null`. No
  synthetic document per frame, nothing to await, nothing to cancel. Measured
  at 19 µs per primitive before any of this was written.

- **A generic browser host.** Arrows and WASD, a fixed-step accumulator with
  bounded catch-up, dialogs built from the snapshot, held keys cleared on blur,
  and local `.ov` loading that reads the file in the tab and sends it nowhere.
  It has no knowledge of either bundled game.

- **`ov-game`** — `validate`, `inspect`, `simulate`, `brief`, `capabilities`.
  `simulate --script` plays a recorded route and is authoritative; without one
  a built-in sweep tries its best and says that is what it did, because a
  walker that does not understand the room cannot promise to finish one.

- **A capability registry**, on the first commit rather than after the first
  bug. Every event, effect, comparison, shape and style key, each marked with
  whether this version runs it. `docs/AUTHORING.md`, the JSON Schema and
  `ov-game brief` are all generated from it, and the checks assert both
  directions: everything marked `run: true` is reachable, everything marked
  `run: false` is refused by name.

  This exists because the other half of the ecosystem learned it expensively.
  Motion's `kind: image` was declared, listed as drawn, and drew nothing for
  months; `style.dash` was accepted and ignored for four minor versions. Both
  are the same fault, and neither is catchable by a type.

- **`no-finish` is an error, not a warning.** A document where no rule ever
  finishes the game is refused. Every other check can pass while it is true,
  and the only symptom is a player wandering a room forever.

- **Three example games**, played by the same code.

  *Somewhere to Sleep* adapts a GeoGazette motion story about vehicular
  homelessness — ten scenes, 368 annotations, no map tiles. The story already
  drew the town; the game hands you the wheel. Its scoring is the story's own
  arithmetic (scene six totals the cost of looking as "Market 15 · Curb 10 ·
  Private 20") and its win condition is the story's thesis: a designated site
  refuses you until a space has been assigned, because "Do not arrive on an
  assumption" is a rule you can implement rather than caption. Two endings —
  the gate closes at eleven, and learning the town takes time. Minutes are the
  only number; nothing is scored as points.

  *Help the AI Choose* makes the route part of the question — three terminals
  in three bays, and the wrong bay is already a wrong answer.

  *Three Coins* has no dialogs at all, and exists to show the engine is not
  the first game in disguise.

### Known limitations

- One moving body. Two are refused rather than silently moving whichever came
  first, because collision between moving things is not implemented.
- No replay, no hashing, no verification of a recorded run.
- No images, no sound, no gravity, no scrolling, no second room.
- `simulate` without a `--script` cannot be trusted to finish a game with
  interior walls, and says so.
- The browser bundle carries Motion's narration path, which posts to
  `/api/generate-voice`. A game document has no narration and never reaches
  it, but it is bundled weight, and it is the same upstream point as the next
  line.
- The browser bundle excludes `mediabunny` by name. Motion's root entry
  re-exports its video path, which a game never reaches; a drawing-only subpath
  upstream would make the exclusion unnecessary.
