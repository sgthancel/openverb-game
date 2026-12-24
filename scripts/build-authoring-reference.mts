/**
 * docs/AUTHORING.md, generated from the brief, which is generated from the
 * capability registry.
 *
 * There is no second copy of the vocabulary anywhere. The package ships one
 * description of what it can do, `authoringBrief()` renders it, this writes it
 * to a file for people reading the repository, `ov-game brief` prints it for
 * whatever is writing documents, and a host can serve it. Four readers, one
 * source.
 *
 * Motion shipped 0.7.0 with tweens, draw, exits, easings, groups and actors,
 * and documentation that mentioned none of them - so every document written
 * that month used nothing newer than 0.4.0. Not because authors lacked
 * imagination, but because the available evidence suggested nothing else
 * existed. This is the guard against repeating that.
 *
 * `--check` fails if the file on disk has drifted.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { authoringBrief } from "../dist/brief.js"
import { CAPABILITIES } from "../dist/capabilities.js"

const text = `<!--
  GENERATED FILE. Do not edit.

  Written by scripts/build-authoring-reference.mts from the capability
  registry in src/capabilities.ts. Edit the registry, or the brief in
  src/brief.ts, and run \`npm run docs:authoring\`.

  \`npm run check:docs\` fails if this file and the registry disagree.
-->

# Authoring an OpenVerb game document

\`\`\`
@openverb/game  ${CAPABILITIES.version}
@openverb/motion ${CAPABILITIES.renderer}  (the renderer underneath)
\`\`\`

This is the same text \`ov-game brief\` prints and \`authoringBrief()\` returns.
It is meant to be handed to whatever writes your documents, person or model
alike.

\`\`\`text
${authoringBrief()}
\`\`\`
`

const path = "docs/AUTHORING.md"

if (process.argv.includes("--check")) {
  let current = ""
  try {
    current = readFileSync(path, "utf8")
  } catch {
    console.error(`${path} is missing. Run \`npm run docs:authoring\`.`)
    process.exit(1)
  }
  if (current !== text) {
    console.error(`${path} is out of date with the capability registry. Run \`npm run docs:authoring\`.`)
    process.exit(1)
  }
  console.log(`${path} matches the registry.`)
} else {
  mkdirSync("docs", { recursive: true })
  writeFileSync(path, text)
  console.log(`${path} written (${text.length} bytes)`)
}
