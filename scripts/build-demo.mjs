/**
 * Bundle the demonstration page.
 *
 * esbuild, because the package is CommonJS like the rest of the OpenVerb
 * packages and a browser needs it bundled either way. The .ov documents are
 * inlined as text so the page is a file you can open without a server - a
 * demonstration that needs a dev server before it demonstrates anything is a
 * demonstration most people will not see.
 */

import { build } from "esbuild"
import { copyFileSync, readFileSync } from "node:fs"

copyFileSync("examples/action-terminal.ov", "examples/browser/action-terminal.ov.txt")
copyFileSync("examples/collect-and-finish.ov", "examples/browser/collect-and-finish.ov.txt")
copyFileSync("examples/somewhere-to-sleep.ov", "examples/browser/somewhere-to-sleep.ov.txt")
copyFileSync("examples/night-circuit.ov", "examples/browser/night-circuit.ov.txt")

const result = await build({
  entryPoints: ["examples/browser/demo.ts"],
  outfile: "examples/browser/demo.js",
  bundle: true,
  /**
   * A classic script, not a module.
   *
   * The first version of this bundled to ESM and the page loaded it with
   * `<script type="module">`. That works behind a server and fails on a file
   * you double-click: a module script is fetched under CORS rules, a
   * `file://` page has a null origin, and the browser refuses it. The page
   * then renders its own static HTML - a heading, an empty dropdown, no
   * canvas - and looks broken rather than blocked, with the reason only in a
   * console nobody opened.
   *
   * Classic scripts are exempt from that check, so an IIFE opens from disk.
   * The claim three lines up is now true, and `assertOpensFromDisk` below
   * fails the build if these two ever drift apart again.
   */
  format: "iife",
  target: "es2020",
  loader: { ".txt": "text" },
  /**
   * Motion's root entry re-exports `export-video`, which lazily requires
   * `mediabunny` - an optional peer for writing MP4s that a game has no use
   * for. Nothing here calls `exportVideo`, so it is never reached at run
   * time, but a bundler follows the import anyway.
   *
   * Worth raising upstream: a drawing-only subpath on Motion would let a game
   * bundle avoid the video path altogether rather than excluding it by name.
   */
  external: ["mediabunny"],
  logLevel: "info",
  metafile: true,
})

/**
 * The page promises it opens from disk. Check that it still can.
 *
 * Two independent things have to agree - how this file bundles, and how the
 * HTML loads the result - and nothing but this connects them.
 */
function assertOpensFromDisk() {
  const html = readFileSync("examples/browser/index.html", "utf8")
  const tag = html.match(/<script[^>]*src="[^"]*demo\.js"[^>]*>/)
  if (!tag) throw new Error("index.html does not load demo.js at all.")
  if (/type\s*=\s*["']module["']/.test(tag[0])) {
    throw new Error(
      "index.html loads demo.js as a module, which a browser refuses to fetch " +
        "from a file:// page. Drop type=\"module\", or serve the page."
    )
  }
}
assertOpensFromDisk()

const bytes = Object.values(result.metafile.outputs)[0].bytes
console.log(`examples/browser/demo.js — ${(bytes / 1024).toFixed(1)} KiB`)
console.log("Open examples/browser/index.html directly — no server needed.")
