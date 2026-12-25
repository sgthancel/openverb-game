/**
 * Can the demonstration page actually be opened from disk?
 *
 * It shipped as an ES module and could not. A `file://` page has a null
 * origin, a module script is fetched under CORS rules, and the browser
 * refuses it before running a line - so the page drew its static HTML, an
 * empty dropdown and no canvas, and looked broken rather than blocked.
 *
 * Nothing caught it because every automated check either ran in Node or went
 * through a local server, and a server is exactly what hides this fault.
 * These three assertions are what a server cannot tell you.
 */

import { readFileSync } from "node:fs"
import vm from "node:vm"

let failures = 0
const check = (ok: boolean, what: string, why = "") => {
  if (ok) console.log(`  ok   ${what}`)
  else {
    console.error(`  FAIL ${what}${why ? ` — ${why}` : ""}`)
    failures += 1
  }
}

const html = readFileSync("examples/browser/index.html", "utf8")
const js = readFileSync("examples/browser/demo.js", "utf8")

/** 1. The HTML must not ask for a module. */
const tag = html.match(/<script[^>]*src="[^"]*demo\.js"[^>]*>/)?.[0] ?? ""
check(tag !== "", "index.html loads demo.js")
check(
  !/type\s*=\s*["']module["']/.test(tag),
  "it is loaded as a classic script",
  "a module script is refused from a file:// page"
)

/**
 * 2. The bundle must BE a classic script. `vm.Script` uses the same grammar a
 *    browser uses for a non-module script, so an `import` or `export` left at
 *    the top level is a syntax error here exactly as it would be there.
 */
try {
  new vm.Script(js, { filename: "demo.js" })
  check(true, "demo.js parses as a classic script")
} catch (error) {
  check(false, "demo.js parses as a classic script", (error as Error).message)
}

/**
 * 3. Starting a game must need no network request. `fetch` is blocked from a
 *    file:// page too, so a document loaded over the wire would fail the same
 *    way one step later. Both games are inlined as text instead.
 *
 *    The bundle does contain `fetch` calls - Motion's narration path, which
 *    posts to `/api/generate-voice`. A game document has no narration and
 *    never enters that path, so it is dead weight rather than a dependency.
 *    Asserting against the bundle would therefore be asserting against
 *    Motion's internals; the claim that belongs to this package is that its
 *    own code never reaches for the network, so that is what is checked.
 */
for (const marker of ["profile: game", "Help the AI Choose", "Three Coins", "Somewhere to Sleep", "Night Circuit"]) {
  check(js.includes(marker), `the bundle inlines ${JSON.stringify(marker)}`)
}

const ours = [
  "examples/browser/demo.ts",
  "src/index.ts",
  "src/browser/index.ts",
  "src/motion/index.ts",
  "src/parse.ts",
  "src/compile.ts",
  "src/runtime.ts",
]
const reaches = ours.filter((f) => /\b(fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/.test(readFileSync(f, "utf8")))
check(reaches.length === 0, "nothing in this package reaches for the network", reaches.join(", "))

/**
 * And no Node-only global, which is how `Buffer is not defined` shipped once.
 *
 * Comments are stripped first. The comment in `parse.ts` that explains that
 * very bug names `Buffer` three times, and a check that fails on the record
 * of a fix teaches people to delete the record.
 */
const code = (f: string) =>
  readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
const nodeOnly = ours.filter((f) => /\b(Buffer|process|__dirname|require)\s*[.(\[]/.test(code(f)))
check(nodeOnly.length === 0, "no Node-only global on the browser path", nodeOnly.join(", "))

console.log("")
if (failures) {
  console.error(`${failures} failure(s) — the page would not open from disk.`)
  process.exit(1)
}
console.log("The demonstration page opens from a file:// URL.")
