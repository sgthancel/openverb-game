/**
 * A played route, recorded as one animated SVG that plays in a README.
 *
 * WHY AN SVG AND NOT A VIDEO. Both places this is meant to play resolve a
 * relative image path to the same bytes on `raw.githubusercontent.com` - GitHub
 * by rewriting it to `/<owner>/<repo>/raw/<branch>/<path>`, which redirects
 * there, npm by rewriting it to `raw.githubusercontent.com/<repo>/HEAD/<path>`.
 * Measured against that response rather than assumed:
 *
 *   Content-Type: image/svg+xml
 *   Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox
 *
 * What survives that is narrow, and worth stating exactly:
 *
 *   SMIL <animate> / <set>      plays   - markup, not script
 *   inline <style>, @keyframes  applies - style-src 'unsafe-inline'
 *   <script>                    blocked - default-src 'none', and `sandbox`
 *   anything fetched            blocked - fonts, tiles, external images
 *
 * Not camo. `camo.githubusercontent.com` is GitHub's proxy for images hosted on
 * someone else's domain; an image committed in the repository never goes near
 * it. The distinction does not change a line of what follows - the policy is
 * just as strict either way - but a comment that names the wrong mechanism
 * sends the next person to the wrong documentation.
 *
 * So the output is a flipbook. Every frame is drawn by the same `drawGame` the
 * browser host uses, and each frame is a <g> that SMIL switches on for its slot.
 * There is no second renderer and no second simulation, so there is nothing that
 * can drift out of step with the game people actually play.
 *
 * This is a port of the flipbook assembly in Motion's own
 * `scripts/export-svg-animation.mjs`, which does the same job for a film. The
 * shared part is the element pool and the discrete <animate>; the part that is
 * this package's own is everything above it - stepping a simulation and drawing
 * a heads-up display, neither of which a film has.
 *
 * WHAT IT IS NOT. Not a second source of truth about whether a game works:
 * `simulate` decides that. A recording of a route that does not finish is still
 * written, and says so in its result, because a half-played route is sometimes
 * exactly the clip you want.
 */

import type { CompiledGame, GameSnapshot, GameStatus } from "./types"
import type { VariableValue } from "./schema"
import { TICK_RATE } from "./schema"
import { createGame, type GameRuntime } from "./runtime"
import { drawGame, type DrawOptions } from "./motion"

/* ── the route ─────────────────────────────────────────────────────────── */

/**
 * One instruction in a route.
 *
 * Deliberately the same shape the CLI reads from a `.route.json` beside each
 * game: a route is authored by hand, so it has to be editable without a tool.
 */
export type ScriptStep =
  | { hold: "up" | "down" | "left" | "right"; ticks: number }
  | { wait: number }
  | { choice: [string, string] }

/** What one tick of a route asks the runtime to do. */
export interface RouteTick {
  directions?: { up?: boolean; down?: boolean; left?: boolean; right?: boolean }
  choice?: { dialogId: string; optionId: string }
}

/**
 * A route, flattened to one instruction per tick.
 *
 * Both `simulate` and `record` drive a game through this, so a clip can never
 * show a route playing differently from the way the checks played it. That was
 * the point of extracting it: two loops that each interpreted the same JSON
 * were two chances to disagree.
 */
export function* routeTicks(script: readonly ScriptStep[]): Generator<RouteTick> {
  for (const step of script) {
    if ("choice" in step) {
      yield { choice: { dialogId: step.choice[0], optionId: step.choice[1] } }
    } else if ("wait" in step) {
      for (let i = 0; i < step.wait; i++) yield {}
    } else {
      for (let i = 0; i < step.ticks; i++) yield { directions: { [step.hold]: true } }
    }
  }
}

/* ── the heads-up display ──────────────────────────────────────────────── */

/**
 * The state a player can see that is not in the world.
 *
 * In the browser the score, the feedback line and the dialog are DOM beside the
 * canvas, because that is how they get to be selectable text and a real focus
 * ring. An SVG in a README has no DOM beside it, so a recording draws them into
 * the frame - otherwise a reader watches a rectangle slide about with no way to
 * tell that anything is being decided, which is the opposite of the point.
 *
 * Drawn after the game, so it is always legible over whatever the world put
 * underneath it.
 */
export interface ChromeStyle {
  panel: string
  text: string
  dim: string
  accent: string
  font: string
}

export const DEFAULT_CHROME: ChromeStyle = {
  panel: "rgba(8, 14, 20, 0.82)",
  text: "#F4F2EA",
  dim: "#B1C0CA",
  accent: "#E6A94C",
  font: "system-ui, -apple-system, Segoe UI, sans-serif",
}

const show = (value: VariableValue): string =>
  typeof value === "boolean" ? (value ? "yes" : "no") : String(value)

/**
 * Break a line to fit a width, measuring with the context that will draw it.
 *
 * `measureText` rather than a character count: the dialog prompts in these games
 * are sentences, and a count puts the break in a visibly wrong place.
 */
function wrap(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  maxLines: number
): string[] {
  const words = String(text).split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ""
  let cut = false
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (line && context.measureText(next).width > width) {
      lines.push(line)
      line = word
      if (lines.length === maxLines) {
        // `line` still holds a word that did not fit, so there is more text.
        cut = true
        break
      }
    } else {
      line = next
    }
  }
  if (line && lines.length < maxLines) lines.push(line)
  // An ellipsis where there was more, so a clipped line reads as clipped rather
  // than as a sentence the author forgot to finish.
  else if (cut && lines.length > 0) lines[lines.length - 1] += " …"
  return lines
}

function drawChrome(
  context: CanvasRenderingContext2D,
  game: CompiledGame,
  snapshot: GameSnapshot,
  width: number,
  height: number,
  title: string,
  style: ChromeStyle
): void {
  const unit = height / 405
  const pad = Math.round(10 * unit)
  const size = (n: number) => `${Math.max(9, Math.round(n * unit))}px ${style.font}`

  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
  context.textBaseline = "middle"

  /* -- the top strip: what this is, and the numbers that are changing ----- */

  const strip = Math.round(30 * unit)
  context.fillStyle = style.panel
  context.fillRect(0, 0, width, strip)

  context.textAlign = "left"
  context.font = `600 ${size(14)}`
  context.fillStyle = style.text
  context.fillText(title, pad, strip / 2)

  /**
   * Only the variables the document nominates.
   *
   * `meta.status_variables` is the author saying "a player can see this one".
   * Printing every variable instead would put a game's bookkeeping - the
   * `seen_market` flags that exist to stop a dialog charging twice - on screen
   * as if it were part of the scoreboard.
   */
  const names = game.meta.status_variables ?? []
  if (names.length > 0) {
    context.textAlign = "right"
    context.font = `600 ${size(13)}`
    const parts = names
      .filter((n) => snapshot.variables[n] !== undefined)
      .map((n) => `${n.replace(/_/g, " ").toUpperCase()} ${show(snapshot.variables[n]!)}`)
    context.fillStyle = style.accent
    context.fillText(parts.join("   "), width - pad, strip / 2)
  }

  /* -- the bottom strip: the ending, a dialog, or a line of feedback ------ */

  const dialog = snapshot.activeDialog
  const outcome = snapshot.outcome

  if (outcome) {
    const band = Math.round(84 * unit)
    context.fillStyle = style.panel
    context.fillRect(0, height - band, width, band)
    context.textAlign = "center"
    context.font = `700 ${size(26)}`
    context.fillStyle = outcome.outcome === "won" ? style.accent : style.dim
    context.fillText(outcome.outcome === "won" ? "COMPLETE" : "OVER", width / 2, height - band + 26 * unit)
    if (outcome.message) {
      context.font = size(13)
      context.fillStyle = style.text
      for (const [i, line] of wrap(context, outcome.message, width - pad * 6, 2).entries()) {
        context.fillText(line, width / 2, height - band + (50 + i * 17) * unit)
      }
    }
    return
  }

  if (dialog) {
    const lineHeight = 17 * unit
    context.font = size(13)
    const prompt = wrap(context, dialog.prompt, width - pad * 4, 3)
    const band = Math.round(
      (dialog.title ? 22 : 6) * unit + prompt.length * lineHeight + dialog.options.length * lineHeight + 22 * unit
    )
    const top = height - band
    context.fillStyle = style.panel
    context.fillRect(0, top, width, band)

    let y = top + 16 * unit
    context.textAlign = "left"
    if (dialog.title) {
      context.font = `700 ${size(12)}`
      context.fillStyle = style.accent
      context.fillText(dialog.title.toUpperCase(), pad, y)
      y += 20 * unit
    }
    context.font = size(13)
    context.fillStyle = style.text
    for (const line of prompt) {
      context.fillText(line, pad, y)
      y += lineHeight
    }
    y += 4 * unit
    context.font = size(12)
    context.fillStyle = style.dim
    for (const option of dialog.options) {
      context.fillText(`·  ${option.label}`, pad + 6 * unit, y)
      y += lineHeight
    }
    return
  }

  if (snapshot.feedback) {
    /**
     * Wrapped, not clipped.
     *
     * The first version drew feedback as a single line, and the first recording
     * of the parking game ended sentences with "...and tells you to" — the line
     * that explains why the player was turned away, cut off exactly where the
     * explanation starts. A refusal a reader cannot finish reading is the same
     * as no refusal at all.
     */
    const lineHeight = 17 * unit
    context.font = size(13)
    const lines = wrap(context, snapshot.feedback, width - pad * 2, 3)
    const band = Math.round(lines.length * lineHeight + 16 * unit)
    context.fillStyle = style.panel
    context.fillRect(0, height - band, width, band)
    context.textAlign = "left"
    context.fillStyle = style.text
    let y = height - band + 8 * unit + lineHeight / 2
    for (const line of lines) {
      context.fillText(line, pad, y)
      y += lineHeight
    }
  }
}

/* ── the flipbook ──────────────────────────────────────────────────────── */

/** Something that records drawing and can hand back an SVG document. */
export interface RecordCanvas {
  getContext(kind: "2d"): CanvasRenderingContext2D
  toSvg(background: string): string
}

/**
 * Makes one. Injected rather than imported: the only implementation is a Node
 * script that Motion ships, and this file has to stay loadable in a browser.
 */
export type CanvasFactory = (width: number, height: number) => RecordCanvas

export interface RecordOptions extends DrawOptions {
  /** Frame width in pixels. Height follows from the world's 16:9. */
  width?: number
  /** Frames a second in the finished animation. The simulation always runs at 60. */
  fps?: number
  /** Decimal places kept in coordinates. One is already well under a pixel. */
  precision?: number
  /** Stop after this many frames, however much route is left. */
  maxFrames?: number
  /** Seconds to hold the last frame before the loop restarts. */
  hold?: number
  /** Ticks to stand still on an open dialog so a reader can take it in. */
  dwell?: number
  /** Draw the score, dialogs and ending into the frame. On by default. */
  chrome?: boolean
  chromeStyle?: Partial<ChromeStyle>
  /** The name in the top strip. Defaults to the document's. */
  title?: string
}

export interface Recording {
  svg: string
  bytes: number
  frames: number
  /** Element references a naive flipbook would need, one per element per frame. */
  slots: number
  /** References actually written, after the shared scenery was hoisted out. */
  emitted: number
  /** Distinct shapes in <defs>. */
  distinct: number
  /** Elements drawn once for the whole clip, rather than switched per frame. */
  shared: number
  /** Simulation ticks consumed, and where the game ended up. */
  ticks: number
  status: GameStatus
  seconds: number
  width: number
  height: number
}

/**
 * Shorter numbers, same picture.
 *
 * The canvas shim writes three decimals. At README sizes the third is a
 * thousandth of a pixel, and dropping it is most of the reason these files are
 * small enough to commit.
 */
function thin(svg: string, digits: number): string {
  if (!Number.isFinite(digits) || digits >= 3) return svg
  return svg.replace(/-?\d+\.\d+/g, (m) => String(Number(Number(m).toFixed(digits))))
}

/** The frame's drawing, without its own <svg> wrapper. */
function inner(svg: string): string {
  return svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>"))
}

/**
 * The frame body as a flat list of elements.
 *
 * The shim emits only <rect>, <path> and <text>, all at the top level, so this
 * split is lossless. It is checked rather than assumed: if the pieces do not add
 * back up to the body the recording stops, because the alternative is quietly
 * dropping part of a frame and shipping a picture with a hole in it.
 */
function elementsOf(body: string): string[] {
  const els = body.match(/<[^>]+\/>|<text[^>]*>[\s\S]*?<\/text>/g) ?? []
  const got = els.reduce((n, el) => n + el.length, 0)
  if (got !== body.length) {
    throw new Error(
      `frame split lost ${body.length - got} bytes — the canvas emitted something ` +
        `this recorder does not know how to take apart`
    )
  }
  return els
}

const escapeAttr = (s: string): string =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/**
 * Play a route and return it as one animated SVG.
 *
 * Deterministic in the same way the game is: the same document and the same
 * route produce the same bytes, which is what makes a committed recording
 * reviewable in a diff.
 */
export function recordRoute(
  game: CompiledGame,
  script: readonly ScriptStep[],
  canvasFor: CanvasFactory,
  options: RecordOptions = {}
): Recording {
  const width = Math.max(160, Math.round(options.width ?? 720))
  const height = Math.round((width * game.world.height) / game.world.width)
  const fps = Math.max(1, Math.min(30, Math.round(options.fps ?? 10)))
  const precision = options.precision ?? 1
  const maxFrames = Math.max(1, Math.round(options.maxFrames ?? 400))
  const hold = Math.max(0, options.hold ?? 1.5)
  const dwell = Math.max(0, Math.round(options.dwell ?? TICK_RATE))
  const chrome = options.chrome !== false
  const style = { ...DEFAULT_CHROME, ...options.chromeStyle }
  const title = options.title ?? game.meta.title

  /**
   * How many ticks pass between captured frames.
   *
   * The simulation always runs at 60 ticks a second — that is a property of the
   * runtime, not a setting — so a clip at 10fps samples every sixth tick and
   * plays back at life speed. Nothing is simulated differently for the camera.
   */
  const ticksPerFrame = Math.max(1, Math.round(TICK_RATE / fps))

  const background = options.background ?? game.world.background ?? "#0B1420"
  const runtime: GameRuntime = createGame(game)

  const pool = new Map<string, number>()
  const frames: number[][] = []

  const capture = (snapshot: GameSnapshot): void => {
    const canvas = canvasFor(width, height)
    const context = canvas.getContext("2d")
    /**
     * An explicit background on every frame.
     *
     * `drawGame` falls back to `clearRect` when a game declares none, and the
     * canvas this records through does not implement `clearRect` — it
     * implements exactly what Motion's renderer calls and nothing else. Passing
     * a colour means that branch is never reached from here.
     */
    drawGame(context, game, snapshot, { width, height }, { ...options, background })
    if (chrome) drawChrome(context, game, snapshot, width, height, title, style)
    const body = thin(inner(canvas.toSvg(background)), precision)
    frames.push(
      elementsOf(body).map((el) => {
        let id = pool.get(el)
        if (id === undefined) {
          id = pool.size
          pool.set(el, id)
        }
        return id
      })
    )
  }

  capture(runtime.getSnapshot())

  let ticks = 0
  const advance = (input: RouteTick): void => {
    runtime.step(input)
    ticks += 1
    if (ticks % ticksPerFrame === 0) capture(runtime.getSnapshot())
  }

  for (const input of routeTicks(script)) {
    if (runtime.getSnapshot().status !== "running") break
    if (frames.length >= maxFrames) break
    /**
     * Stand still while a dialog is open, so it can be read.
     *
     * A route answers a dialog two ticks after it opens, which is correct for a
     * check and useless for a clip: at eight frames a second the sampler steps
     * over a dialog that was on screen for a thirtieth of a second, and the
     * first recording of the parking game contained not one of its four
     * conversations. The whole game is those conversations.
     *
     * These extra ticks cannot change the outcome, and that is a property of
     * the runtime rather than a hope: an open dialog freezes movement, so the
     * player cannot cross a trigger edge, and there is no `tick` event for a
     * rule to fire on. Nothing in the vocabulary can observe the delay. The
     * reported tick count still says how long the recording ran, so the
     * difference from `simulate` is visible rather than hidden.
     */
    if (input.choice && dwell > 0 && runtime.getSnapshot().activeDialog) {
      for (let i = 0; i < dwell && runtime.getSnapshot().status === "running"; i++) advance({})
    }
    advance(input)
  }

  const final = runtime.getSnapshot()
  // Always end on where it actually got to, even if the last sample fell short.
  if (ticks % ticksPerFrame !== 0 || frames.length === 1) capture(final)

  /**
   * The ending, held.
   *
   * A loop that cuts the instant a game is won shows the result for a tenth of a
   * second. Repeating the last frame's slot costs nothing — it is the same
   * elements, pointed at again — and gives a reader time to read it.
   */
  const holdFrames = Math.round(hold * fps)
  const last = frames[frames.length - 1]!
  for (let i = 0; i < holdFrames; i++) frames.push(last)

  const count = frames.length
  const seconds = count / fps

  /**
   * The scenery is drawn once, not once per frame.
   *
   * Pooling identical elements into <defs> gets the distinct count down but not
   * the file size, because every frame still needs its own <use> for each of
   * them: the first recording of the parking game was 96% reused and still 515
   * KB, almost all of it eleven thousand <use> elements pointing at five hundred
   * shapes. A game is mostly static — the road, the buildings, their labels —
   * so the fix is structural rather than another compression trick.
   *
   * Every frame opens with the same run of elements and closes with the same
   * run, because paint order is z-then-declaration and the scenery sorts below
   * the things that move. So the longest common prefix and suffix are hoisted
   * out and drawn once, always visible, and only the middle is switched. This
   * is order-preserving by construction, which is the reason for doing it this
   * way rather than hoisting every element that happens to appear in all
   * frames: that would silently move the heads-up display underneath the player.
   */
  const shortest = frames.reduce((n, f) => Math.min(n, f.length), Infinity)
  let head = 0
  while (head < shortest && frames.every((f) => f[head] === frames[0]![head])) head += 1
  let tail = 0
  while (
    tail < shortest - head &&
    frames.every((f) => f[f.length - 1 - tail] === frames[0]![frames[0]!.length - 1 - tail])
  ) {
    tail += 1
  }

  const prefix = frames[0]!.slice(0, head)
  const suffix = tail > 0 ? frames[0]!.slice(frames[0]!.length - tail) : []
  const middles = frames.map((f) => f.slice(head, f.length - tail))

  /**
   * Checked, not assumed. A frame has to be exactly what it was before this
   * split, or the animation is quietly missing drawing that the checks have
   * already passed on.
   */
  for (const [i, ids] of frames.entries()) {
    const rebuilt = [...prefix, ...middles[i]!, ...suffix]
    if (rebuilt.length !== ids.length || rebuilt.some((id, j) => id !== ids[j])) {
      throw new Error(`hoisting the shared scenery changed frame ${i}`)
    }
  }

  const defs =
    "<defs>" + [...pool.keys()].map((el, i) => `<g id="e${i}">${el}</g>`).join("") + "</defs>"

  const uses = (ids: readonly number[]): string =>
    // Both spellings: href is SVG2, xlink:href is what older renderers want.
    ids.map((id) => `<use href="#e${id}" xlink:href="#e${id}"/>`).join("")

  const groups = middles.map((ids, i) => {
    // `discrete` makes the switch a hard cut rather than a fade, which is what a
    // flipbook wants; `indefinite` loops it with no script to do the looping.
    const a = i / count
    const b = (i + 1) / count
    const isLast = i === count - 1
    const keyTimes = isLast ? `0;${a.toFixed(5)};1` : `0;${a.toFixed(5)};${b.toFixed(5)};1`
    const values = isLast ? "none;inline;inline" : "none;inline;none;none"
    return (
      `<g display="none">` +
      `<animate attributeName="display" calcMode="discrete" repeatCount="indefinite" ` +
      `dur="${seconds.toFixed(3)}s" keyTimes="${keyTimes}" values="${values}"/>` +
      uses(ids) +
      `</g>`
    )
  })

  const label =
    `${title} — ${count} frames of recorded play` +
    (final.outcome ? `, ${final.outcome.outcome}` : "")

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ` +
    `role="img" aria-label="${escapeAttr(label)}">` +
    `<title>${escapeAttr(title)}</title>` +
    defs +
    uses(prefix) +
    groups.join("") +
    uses(suffix) +
    `</svg>`

  const slots = frames.reduce((n, f) => n + f.length, 0)
  const emitted = prefix.length + suffix.length + middles.reduce((n, m) => n + m.length, 0)

  return {
    svg,
    bytes: svg.length,
    frames: count,
    slots,
    emitted,
    distinct: pool.size,
    shared: prefix.length + suffix.length,
    ticks,
    status: final.status,
    seconds,
    width,
    height,
  }
}
