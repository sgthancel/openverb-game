/**
 * Turning text into a document, and refusing text that should not become one.
 *
 * A game document is data that a stranger - or a model - wrote, and this
 * runtime will walk every field of it. So the parse step is a boundary, not a
 * convenience: it decides what is allowed to exist before anything else sees
 * it.
 *
 * THREE THINGS ARE REFUSED HERE RATHER THAN LATER.
 *
 * Custom tags. `JSON_SCHEMA` is the narrowest js-yaml offers: strings,
 * numbers, booleans, null, maps and sequences. No `!!js/function`, no dates,
 * no regexps, nothing that turns a document into an instruction.
 *
 * Shared structure. YAML aliases make `*a` point at the same object as `&a`,
 * which is not an expansion bomb in js-yaml - references are shared, not
 * copied - but it does mean one object can appear in a hundred places, and
 * a runtime that mutated it would change all hundred. Rather than reason
 * about that, a document whose tree is not a tree is refused.
 *
 * Prototype keys. `__proto__` in a mapping is never a field a game needs and
 * always a field that was put there to see what would happen.
 *
 * WHAT IS NOT DONE HERE. Nothing is corrected. A document with a missing
 * field comes back with a diagnostic naming the field, and the original text
 * is left as it was. Silently repairing an author's document teaches them
 * that the broken form works, and the next document is broken the same way
 * somewhere a repair cannot reach.
 */

import * as yaml from "js-yaml"
import { LIMITS, type GameDocument } from "./schema"

export interface Finding {
  rule: string
  severity: "error" | "warn"
  /** Field path, as a reader would write it: `entities[2].body.bounds`. */
  where: string
  message: string
}

export interface ParseResult {
  document: GameDocument | null
  findings: Finding[]
}

const error = (rule: string, where: string, message: string): Finding => ({
  rule,
  severity: "error",
  where,
  message,
})

/** Keys that are never a field and always an attempt. */
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"])

/** Nodes allowed in one document, so a small file cannot become a large one. */
const MAX_NODES = 200_000

/**
 * Walk the parsed value and assert it is a finite, acyclic, unshared tree.
 *
 * Throws rather than collecting, because a document that fails this is not
 * one whose other problems are worth reporting.
 */
function assertTree(root: unknown): void {
  const seen = new Set<object>()
  let nodes = 0

  const walk = (value: unknown, path: string): void => {
    nodes += 1
    if (nodes > MAX_NODES) {
      throw new Error(`This document has more than ${MAX_NODES} nodes, at ${path}.`)
    }
    if (value === null || typeof value !== "object") return

    const object = value as object
    if (seen.has(object)) {
      throw new Error(
        `${path} is the same object as somewhere else in the document, which a YAML alias does. Write the value out in full.`
      )
    }
    seen.add(object)

    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`))
      return
    }

    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new Error(`${path} declares \`${key}\`, which is not a field.`)
      }
      walk((value as Record<string, unknown>)[key], path ? `${path}.${key}` : key)
    }
  }

  walk(root, "")
}

/**
 * Parse one game document.
 *
 * YAML, or JSON - which is YAML, so the same call reads both and there is no
 * second code path to keep in step.
 */
export function parseGameDocument(source: string): ParseResult {
  const findings: Finding[] = []

  /**
   * `TextEncoder`, not `Buffer`.
   *
   * The first version measured with `Buffer.byteLength`, which exists in Node
   * and not in a browser - so every check passed in CI and the demonstration
   * page threw `Buffer is not defined` on the first document it opened. This
   * entry point is meant to run in both, and nothing about parsing a string
   * is platform-specific; reaching for a Node global was simply habit.
   */
  const bytes = new TextEncoder().encode(source).length
  if (bytes > LIMITS.sourceBytes) {
    return {
      document: null,
      findings: [
        error(
          "source-too-large",
          "",
          `This document is ${bytes} bytes and the limit is ${LIMITS.sourceBytes}.`
        ),
      ],
    }
  }

  let parsed: unknown
  try {
    parsed = yaml.load(source, { schema: yaml.JSON_SCHEMA })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    return { document: null, findings: [error("unparseable", "", message)] }
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      document: null,
      findings: [
        error("not-a-document", "", "The top level of a game document is a mapping."),
      ],
    }
  }

  try {
    assertTree(parsed)
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    return { document: null, findings: [error("unsafe-document", "", message)] }
  }

  const document = parsed as Record<string, unknown>

  /**
   * The profile is checked here and not in validation, because everything
   * validation says assumes the document was trying to be a game. A GeoStory
   * fed to this parser should be told it is a GeoStory, once, rather than
   * handed forty complaints about missing entities.
   */
  if (document.profile !== "game") {
    const got = document.profile === undefined ? "nothing" : JSON.stringify(document.profile)
    findings.push(
      error(
        "wrong-profile",
        "profile",
        `A game document says \`profile: game\`; this one says ${got}.` +
          (document.profile === "geostory"
            ? " This is a GeoStory - play it with @openverb/motion, which draws it."
            : "")
      )
    )
    return { document: null, findings }
  }

  return { document: document as unknown as GameDocument, findings }
}
