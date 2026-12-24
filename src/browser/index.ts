/**
 * A host that can play any game document, and knows nothing about any of them.
 *
 * This is the part most likely to go wrong in the direction that matters. It
 * would be easy to make the demo look finished by teaching the host which
 * answer is right, what the score means, or when to show the ending - and then
 * the second document would not run, and the claim that a game is a document
 * would be false. So the host does exactly four things: it turns keys into
 * directions, it turns elapsed time into whole ticks, it draws the snapshot,
 * and it renders whatever dialog the snapshot says is open. Every decision
 * comes back out of the runtime.
 *
 * THE CLOCK. A fixed step with an accumulator, capped at a few ticks per
 * frame. On a slow frame the simulation catches up a little and then
 * deliberately drops the rest: unbounded catch-up after a long pause turns
 * into a freeze while a thousand ticks run, with the player's held keys
 * applied to all of them. Dropping time is the lesser fault, and it is the one
 * nobody notices.
 *
 * HELD KEYS AND LOST FOCUS. A key held when the window loses focus never
 * sends its keyup, so the player returns to find themselves walking into a
 * wall. Blur, visibility change, pause and dispose all clear the held set.
 */

import { compileGameDocument } from "../compile"
import { loadGame } from "../index"
import { drawGame } from "../motion"
import type { Finding } from "../parse"
import type { GameRuntime } from "../runtime"
import type { CompiledGame, Directions, GameSnapshot } from "../types"
import { parseGameDocument } from "../parse"

export interface MountOptions {
  /** The document to play. Text, as read from a .ov file. */
  source: string
  /** Rendered size. Defaults to the element's own width, 16:9. */
  width?: number
  height?: number
  /** Most ticks run in one animation frame before the rest of the time is dropped. */
  maxCatchUp?: number
  /** Told about every snapshot, for a host that wants to show more. */
  onSnapshot?: (snapshot: GameSnapshot) => void
}

export interface MountedGame {
  readonly runtime: GameRuntime
  readonly findings: readonly Finding[]
  pause(): void
  resume(): void
  restart(): void
  /** Detach everything: listeners, the animation frame, the DOM. */
  dispose(): void
}

/** Arrow keys and WASD, scoped to this instance. */
const KEYS: Record<string, keyof Directions> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  KeyW: "up",
  KeyS: "down",
  KeyA: "left",
  KeyD: "right",
}

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/**
 * Mount a game into an element.
 *
 * Returns null when the document will not load, with the reasons in
 * `findings`, and puts those reasons on screen rather than leaving a blank
 * box - an author looking at a blank box has nothing to act on.
 */
export function mountGame(
  container: HTMLElement,
  options: MountOptions
): MountedGame | { runtime: null; findings: readonly Finding[] } {
  const { runtime, findings } = loadGame(options.source)
  if (!runtime) {
    container.replaceChildren(renderFindings(findings))
    return { runtime: null, findings }
  }

  const compiled = compileGameDocument(parseGameDocument(options.source).document!)
  const width = options.width ?? 1280
  const height = options.height ?? Math.round((width * 9) / 16)
  const maxCatchUp = options.maxCatchUp ?? 5
  const stepMs = 1000 / compiled.tickRate

  /* -- The DOM -------------------------------------------------------- */

  const root = el("div", "ovg")
  const canvas = el("canvas")
  canvas.width = width
  canvas.height = height
  canvas.setAttribute("role", "img")
  canvas.setAttribute(
    "aria-label",
    `${compiled.meta.title}. ${compiled.meta.description ?? ""}`.trim()
  )
  canvas.style.width = "100%"
  canvas.style.height = "auto"
  canvas.style.display = "block"
  canvas.style.aspectRatio = `${compiled.world.width} / ${compiled.world.height}`

  const status = el("div", "ovg-status")
  status.setAttribute("role", "status")
  status.setAttribute("aria-live", "polite")

  const feedback = el("p", "ovg-feedback")
  feedback.setAttribute("role", "status")
  feedback.setAttribute("aria-live", "polite")

  const dialog = el("div", "ovg-dialog")
  dialog.setAttribute("role", "dialog")
  dialog.setAttribute("aria-modal", "true")
  dialog.hidden = true

  const controls = el("div", "ovg-controls")
  const playPause = el("button", "ovg-button", "Pause")
  const restart = el("button", "ovg-button", "Restart")
  playPause.type = "button"
  restart.type = "button"
  controls.append(playPause, restart)

  const stage = el("div", "ovg-stage")
  stage.append(canvas, dialog)

  root.append(status, stage, feedback, controls)
  if (compiled.meta.instructions) {
    root.append(el("p", "ovg-instructions", compiled.meta.instructions))
  }
  container.replaceChildren(root)
  if (findings.length) root.append(renderFindings(findings))

  const context = canvas.getContext("2d")
  if (!context) throw new Error("This browser would not give us a canvas")

  /* -- Input ---------------------------------------------------------- */

  const held = new Set<keyof Directions>()
  /** The choice the player clicked, delivered on the next tick and then cleared. */
  let pending: { dialogId: string; optionId: string } | null = null

  const onKeyDown = (event: KeyboardEvent) => {
    const direction = KEYS[event.code]
    if (!direction) return
    // Only when the game itself has focus, so arrow keys in a form elsewhere
    // on the page still scroll and still type.
    if (!root.contains(document.activeElement) && document.activeElement !== document.body) return
    held.add(direction)
    event.preventDefault()
  }
  const onKeyUp = (event: KeyboardEvent) => {
    const direction = KEYS[event.code]
    if (direction) held.delete(direction)
  }
  const release = () => held.clear()

  window.addEventListener("keydown", onKeyDown)
  window.addEventListener("keyup", onKeyUp)
  window.addEventListener("blur", release)
  document.addEventListener("visibilitychange", release)

  /* -- Drawing and the status row ------------------------------------- */

  function paint(snapshot: GameSnapshot): void {
    drawGame(context!, compiled, snapshot, { width, height })

    const names = compiled.meta.status_variables ?? []
    status.replaceChildren(
      ...names.map((name) => {
        const cell = el("span", "ovg-stat")
        cell.append(el("span", "ovg-stat-name", name), el("span", "ovg-stat-value", String(snapshot.variables[name])))
        return cell
      })
    )
    if (snapshot.outcome) {
      status.append(el("span", "ovg-outcome", snapshot.outcome.outcome === "won" ? "Complete" : "Over"))
    }

    feedback.textContent = snapshot.feedback ?? ""

    const open = snapshot.activeDialog
    if (!open) {
      if (!dialog.hidden) {
        dialog.hidden = true
        dialog.replaceChildren()
        canvas.focus({ preventScroll: true })
      }
      return
    }

    // Only rebuild when the dialog changes, so focus is not stolen every tick.
    if (dialog.dataset.dialogId === open.id) return
    dialog.dataset.dialogId = open.id
    dialog.hidden = false
    dialog.replaceChildren()
    if (open.title) {
      const heading = el("h3", "ovg-dialog-title", open.title)
      heading.id = `ovg-dialog-title-${open.id}`
      dialog.setAttribute("aria-labelledby", heading.id)
      dialog.append(heading)
    }
    dialog.append(el("p", "ovg-dialog-prompt", open.prompt))
    const list = el("div", "ovg-options")
    for (const option of open.options) {
      const button = el("button", "ovg-option", option.label)
      button.type = "button"
      // The host dispatches an id and has no idea which one is right.
      button.addEventListener("click", () => {
        pending = { dialogId: open.id, optionId: option.id }
      })
      list.append(button)
    }
    dialog.append(list)
    ;(list.firstElementChild as HTMLButtonElement | null)?.focus({ preventScroll: true })
  }

  /* -- The clock ------------------------------------------------------ */

  let frame = 0
  let last = 0
  let carried = 0
  let running = true
  let disposed = false

  const tick = (now: number) => {
    if (disposed) return
    frame = requestAnimationFrame(tick)
    if (!running) {
      last = now
      return
    }

    if (last === 0) last = now
    carried += now - last
    last = now

    let steps = 0
    while (carried >= stepMs && steps < maxCatchUp) {
      const directions: Partial<Directions> = {}
      for (const key of held) directions[key] = true
      const choice = pending
      pending = null
      runtime.step(choice ? { directions, choice } : { directions })
      carried -= stepMs
      steps += 1
    }
    // Whatever is left over after the cap is thrown away on purpose.
    if (carried > stepMs) carried = 0

    paint(runtime.getSnapshot())
    options.onSnapshot?.(runtime.getSnapshot())
  }

  playPause.addEventListener("click", () => {
    running = !running
    if (!running) {
      runtime.pause()
      release()
    } else {
      runtime.resume()
      carried = 0
      last = 0
    }
    playPause.textContent = running ? "Pause" : "Play"
    paint(runtime.getSnapshot())
  })

  restart.addEventListener("click", () => {
    runtime.reset()
    release()
    pending = null
    carried = 0
    last = 0
    running = true
    playPause.textContent = "Pause"
    dialog.dataset.dialogId = ""
    paint(runtime.getSnapshot())
  })

  canvas.tabIndex = 0
  paint(runtime.getSnapshot())
  frame = requestAnimationFrame(tick)

  return {
    runtime,
    findings,
    pause: () => playPause.click(),
    resume: () => {
      if (!running) playPause.click()
    },
    restart: () => restart.click(),
    dispose: () => {
      disposed = true
      cancelAnimationFrame(frame)
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", release)
      document.removeEventListener("visibilitychange", release)
      held.clear()
      container.replaceChildren()
    },
  }
}

/** Diagnostics on screen, because a blank frame tells an author nothing. */
function renderFindings(findings: readonly Finding[]): HTMLElement {
  const box = el("div", "ovg-findings")
  box.append(el("h3", "ovg-findings-title", "This document has problems"))
  const list = el("ul")
  for (const finding of findings) {
    const item = el("li", `ovg-finding ovg-${finding.severity}`)
    item.append(
      el("code", "ovg-where", finding.where || "(document)"),
      el("span", "ovg-rule", finding.rule),
      el("span", "ovg-message", finding.message)
    )
    list.append(item)
  }
  box.append(list)
  return box
}

export type { CompiledGame, GameSnapshot }
