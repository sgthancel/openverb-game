/**
 * OpenVerb Game — a playable .ov document.
 *
 * A game here is an ordinary OpenVerb document with `profile: game`. It holds
 * the world, the things in it, the rules that respond to what the player does,
 * and the words the player reads. Nothing about the game lives in the program
 * that runs it: this package loads a document, checks it, simulates it, and
 * hands each tick's state to whatever is drawing. Swap the document and you
 * have a different game, with no code changed - which is the claim the second
 * bundled example exists to keep honest.
 *
 * THE SPLIT. `@openverb/geostory` owns the GeoStory format. `@openverb/motion`
 * owns the drawing. This owns the playing, and depends on Motion rather than
 * drawing anything itself, for the same reason Motion depends on GeoStory
 * rather than parsing anything itself: a host should be able to adopt one
 * without adopting all three.
 *
 * WHAT NEEDS A BROWSER. Only the two subpaths. `@openverb/game/motion` hands a
 * frame to a canvas context, and `@openverb/game/browser` mounts one and reads
 * the keyboard. Everything in this entry point is pure - parse, validate,
 * compile, simulate - so a document can be checked and a game can be played
 * through to its ending in CI, with no display and no DOM.
 */

export * from "./schema"
export * from "./types"
export * from "./world"
export * from "./capabilities"
export * from "./parse"
export * from "./validate"
export * from "./compile"
export * from "./collide"
export * from "./rules"
export * from "./runtime"
export * from "./lint"
export * from "./brief"

import { compileGameDocument } from "./compile"
import { parseGameDocument, type Finding } from "./parse"
import { createGame, type GameRuntime } from "./runtime"
import { validateGameDocument } from "./validate"
import { lintGame } from "./lint"

export interface LoadResult {
  runtime: GameRuntime | null
  findings: Finding[]
}

/**
 * Text in, a playable game out - or the reasons it is not one.
 *
 * The three steps in the order they have to happen, because every host was
 * going to write this function and one of them was going to leave out the
 * validation. A runtime is returned only when there are no errors; warnings
 * come back alongside a runtime that works.
 */
export function loadGame(source: string): LoadResult {
  const parsed = parseGameDocument(source)
  if (!parsed.document) return { runtime: null, findings: parsed.findings }

  const validation = validateGameDocument(parsed.document)
  const findings = [...parsed.findings, ...validation.findings, ...lintGame(parsed.document)]
  if (!validation.valid) return { runtime: null, findings }

  return { runtime: createGame(compileGameDocument(parsed.document)), findings }
}

/** Errors first, then warnings; within each, document order. */
export function sortFindings(findings: Finding[]): Finding[] {
  const rank = (f: Finding) => (f.severity === "error" ? 0 : 1)
  return [...findings].sort((a, b) => rank(a) - rank(b))
}

export * from "./record"
