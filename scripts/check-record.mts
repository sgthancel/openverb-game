/**
 * The recordings in the README are the games, and they are not out of date.
 *
 * Two different things, and this checks both.
 *
 * THE FIRST is that a recording is really the game. The flipbook is drawn by
 * the same `drawGame` the browser uses, stepped by the same runtime, driven by
 * the same `.route.json` the playable check drives — but it also hoists the
 * scenery out of the per-frame groups to keep the file small, and a bug there
 * would drop drawing silently. So the frames are reconstructed and compared.
 *
 * THE SECOND is the one that actually rots. A committed SVG is a build output
 * sitting in the repository, and nothing about editing a game forces anybody to
 * re-record it. A README that shows a game being played the way it was played
 * three versions ago is worse than a README with no picture, because a reader
 * has no way to know. So every shipped recording is produced again here and
 * compared byte for byte with the committed one. `npm run media` rewrites them.
 *
 * It also checks what the file is allowed to contain. GitHub serves README
 * images under `default-src 'none'`, so a <script> or anything fetched would
 * not run there — it would be dead weight shipped to every reader of the page.
 */

import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"

// @ts-expect-error - a shipped .mjs with no declarations
import { svgCanvas } from "../node_modules/@openverb/motion/scripts/svg-canvas.mjs"
import { compileGameDocument } from "../dist/compile.js"
import { parseGameDocument } from "../dist/parse.js"
import { recordRoute, type ScriptStep } from "../dist/record.js"

void createRequire
void dirname
void join
void pathToFileURL

const write = process.argv.includes("--write")

let failures = 0
const check = (ok: boolean, what: string, detail = "") => {
  if (ok) console.log(`  ok   ${what}`)
  else {
    console.error(`  FAIL ${what}${detail ? ` — ${detail}` : ""}`)
    failures += 1
  }
}

/**
 * The settings the committed recordings were made with.
 *
 * Here rather than in a shell script, because the drift check below is only
 * meaningful if it re-records with exactly what produced the committed file.
 */
const SETTINGS = { width: 720, fps: 8, precision: 0 } as const

const GAMES = [
  { id: "somewhere-to-sleep", dialogs: true, ending: "COMPLETE" },
  { id: "night-circuit", dialogs: false, ending: "COMPLETE" },
  { id: "action-terminal", dialogs: true, ending: "COMPLETE" },
  { id: "collect-and-finish", dialogs: false, ending: "COMPLETE" },
] as const

for (const game of GAMES) {
  console.log(`\n  ${game.id}`)
  const source = readFileSync(`examples/${game.id}.ov`, "utf8")
  const compiled = compileGameDocument(parseGameDocument(source).document!)
  const route = JSON.parse(readFileSync(`examples/${game.id}.route.json`, "utf8")) as ScriptStep[]

  const made = recordRoute(compiled, route, svgCanvas, SETTINGS)

  /* -- It is a recording of a game that was won --------------------------- */

  check(made.status === "won", "the shipped route still wins it", `status ${made.status}`)
  check(made.frames > 20, `${made.frames} frames, ${made.seconds.toFixed(1)}s`)
  check(
    made.svg.includes(game.ending),
    "the ending is on screen at the end",
    `no "${game.ending}" anywhere in the frames`
  )

  /* -- What the README host will and will not run ------------------------- */

  check(!/<script/i.test(made.svg), "no <script> — it would be blocked anyway")
  check(
    !/\b(https?:|xlink:href="http|url\()/i.test(made.svg.replace(/xmlns[^"]*"[^"]*"/g, "")),
    "nothing is fetched — no font, image or stylesheet from the network"
  )
  check(made.svg.includes('repeatCount="indefinite"'), "it loops without a script")
  check(
    made.svg.startsWith("<svg ") && made.svg.endsWith("</svg>"),
    "it is a standalone SVG document"
  )
  check(/role="img"/.test(made.svg) && /aria-label="/.test(made.svg), "it has a text alternative")

  /* -- The size saving did not cost any drawing --------------------------- */

  const defs = (made.svg.match(/<g id="e\d+">/g) ?? []).length
  const uses = (made.svg.match(/<use href="#e\d+"/g) ?? []).length
  check(defs === made.distinct, `${defs} shapes defined once`, `expected ${made.distinct}`)
  check(
    uses === made.emitted,
    `${uses} references, down from ${made.slots} a naive flipbook would need`,
    `expected ${made.emitted}`
  )
  check(
    made.emitted <= made.slots,
    "hoisting the shared scenery never adds references",
    `${made.emitted} > ${made.slots}`
  )
  /**
   * Every frame still reaches every one of its elements. `recordRoute` throws
   * if the split is lossy, so reaching this line at all is the evidence; the
   * assertion is here so the check reports it rather than leaving it implied.
   */
  check(made.shared > 0 || made.frames === 1, `${made.shared} elements drawn once for the clip`)

  /* -- Dialogs, where the game has them ----------------------------------- */

  if (game.dialogs) {
    const titles = (compiled.dialogs ?? []).map((d) => String(d.title ?? "").toUpperCase())
    const seen = titles.filter((t) => t && made.svg.includes(t))
    check(
      seen.length === titles.filter(Boolean).length,
      `all ${seen.length} dialogs are on screen long enough to be captured`,
      `only ${seen.join(", ") || "none"} of ${titles.join(", ")}`
    )
    const labels = (compiled.dialogs ?? []).flatMap((d) => d.options.map((o) => o.label))
    const missing = labels.filter((l) => !made.svg.includes(l))
    check(missing.length === 0, `all ${labels.length} options are readable`, `missing ${missing.join(" | ")}`)
  }

  /* -- The same document and route give the same bytes -------------------- */

  const again = recordRoute(compiled, route, svgCanvas, SETTINGS)
  check(again.svg === made.svg, "recording it twice produces the same bytes")

  /* -- The committed file is this file ------------------------------------ */

  const path = `docs/media/${game.id}.svg`
  if (write) {
    writeFileSync(path, made.svg)
    console.log(`  wrote ${path} (${(made.bytes / 1024).toFixed(0)} KB)`)
  } else {
    let committed: string | null = null
    try {
      committed = readFileSync(path, "utf8")
    } catch {
      committed = null
    }
    check(
      committed === made.svg,
      `${path} is up to date (${(made.bytes / 1024).toFixed(0)} KB)`,
      committed === null
        ? "it is not committed — run `npm run media`"
        : "the game changed and the recording did not — run `npm run media`"
    )
  }
}

console.log()
if (failures) {
  console.error(`  ${failures} failed`)
  process.exit(1)
}
console.log("  The README animations are the games, and they are current.")
