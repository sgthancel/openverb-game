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
import { copyFileSync } from "node:fs"

copyFileSync("examples/action-terminal.ov", "examples/browser/action-terminal.ov.txt")
copyFileSync("examples/collect-and-finish.ov", "examples/browser/collect-and-finish.ov.txt")

const result = await build({
  entryPoints: ["examples/browser/demo.ts"],
  outfile: "examples/browser/demo.js",
  bundle: true,
  format: "esm",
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

const bytes = Object.values(result.metafile.outputs)[0].bytes
console.log(`examples/browser/demo.js — ${(bytes / 1024).toFixed(1)} KiB`)
console.log("Open examples/browser/index.html in a browser.")
