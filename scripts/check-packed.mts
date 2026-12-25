/**
 * What the tarball actually contains, against what the README promises.
 *
 * Motion shipped 0.7.1 with a README linking to `docs/AUTHORING.md` and a
 * `files` list that did not include it: the document existed on GitHub and
 * nowhere else, so anyone who installed the package and followed the link
 * found nothing. A promise in a README is part of what gets published, and
 * nothing was checking it.
 *
 * So: ask `npm pack` what is in the tarball, and fail if anything the README
 * or package.json points at is missing - or if something that should have
 * stayed in the repository is in there.
 */

import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"

const require_ = createRequire(import.meta.url)
const pkg = require_("../package.json")

let failures = 0
const check = (ok: boolean, what: string, detail = "") => {
  if (ok) console.log(`  ok   ${what}`)
  else {
    console.error(`  FAIL ${what}${detail ? ` — ${detail}` : ""}`)
    failures += 1
  }
}

const output = execFileSync("npm", ["pack", "--dry-run", "--json"], {
  encoding: "utf8",
  shell: process.platform === "win32",
})
const files: string[] = JSON.parse(output)[0].files.map((f: { path: string }) => f.path)
console.log(`  ${files.length} files in the tarball`)

/** Everything the manifest points at has to be in there. */
const promised = [
  pkg.main,
  pkg.types,
  pkg.bin["ov-game"],
  ...Object.values(pkg.exports as Record<string, unknown>).flatMap((value) =>
    typeof value === "string" ? [value] : Object.values(value as Record<string, string>)
  ),
].map((p) => String(p).replace(/^\.\//, ""))

for (const path of [...new Set(promised)]) {
  check(files.includes(path), `the manifest points at ${path}`)
}

/**
 * Everything the README points at, too — but an image is not a link.
 *
 * A reader of the README on npm or GitHub never sees the tarball. Both resolve
 * a relative path against the repository: GitHub serves it through camo, npm
 * rewrites it to `raw.githubusercontent.com/<repo>/HEAD/<path>`. So what an
 * image has to satisfy is that it is committed at that path, not that it was
 * published — and the recordings deliberately are not published, because
 * shipping 800 KB of animation to every `npm install` would be paying for a
 * picture nobody installing the package is looking at.
 *
 * A `](...)` inside a fenced block is an example, not a link. The first version
 * of this check demanded that `docs/media/my-game.svg` exist, which is a path
 * out of a sample command in the instructions for recording your own game.
 */
const readme = readFileSync("README.md", "utf8")
const prose = readme.replace(/^```[\s\S]*?^```/gm, "")
for (const match of prose.matchAll(/(!?)\[[^\]]*\]\((?!https?:|#)([^)]+)\)/g)) {
  const isImage = match[1] === "!"
  const path = match[2].replace(/^\.\//, "").split("#")[0]
  if (!path || path.endsWith("/")) continue
  if (isImage) {
    check(existsSync(path), `the README image ${path} is committed`)
    check(!files.includes(path), `and not shipped in the tarball — readers fetch it from the repository`)
    continue
  }
  check(files.includes(path), `the README links to ${path}`)
}

/** And the things a reader of the README would expect to find. */
for (const path of [
  "docs/AUTHORING.md",
  "schema/game.schema.json",
  "examples/action-terminal.ov",
  "examples/collect-and-finish.ov",
  // The README tells people to run these; a command in a README is a promise
  // too, even though it is not a link.
  "examples/action-terminal.route.json",
  "examples/collect-and-finish.route.json",
  "examples/somewhere-to-sleep.ov",
  "examples/somewhere-to-sleep.route.json",
  "examples/night-circuit.ov",
  "examples/night-circuit.route.json",
  "examples/night-circuit.tight.route.json",
  "LICENSE",
  "README.md",
]) {
  check(files.includes(path), `${path} is published`)
}

/** Nothing that should have stayed behind. */
for (const unwanted of files.filter(
  (f) =>
    f.startsWith("scripts/") ||
    f.startsWith("tests/") ||
    f.endsWith(".tsbuildinfo") ||
    f.includes("node_modules") ||
    f.endsWith("demo.js") ||
    f.endsWith(".ov.txt")
)) {
  check(false, `${unwanted} should not be in the tarball`)
}
if (!files.some((f) => f.startsWith("scripts/") || f.startsWith("tests/"))) {
  check(true, "no check scripts or fixtures leaked in")
}

console.log("")
if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log("The tarball contains what the package promises.")
