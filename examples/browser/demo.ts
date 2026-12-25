/**
 * The demonstration host.
 *
 * Note what is not here: no answers, no scoring, no idea which terminal is
 * which. It loads a document, mounts it, and offers a file picker so another
 * document can be dropped in. Everything the player sees comes out of the
 * runtime.
 */

import { mountGame, type MountedGame } from "../../src/browser"
import actionTerminal from "./action-terminal.ov.txt"
import collectAndFinish from "./collect-and-finish.ov.txt"
import somewhereToSleep from "./somewhere-to-sleep.ov.txt"
import nightCircuit from "./night-circuit.ov.txt"

const BUNDLED: Record<string, string> = {
  "Somewhere to Sleep": somewhereToSleep,
  "Night Circuit": nightCircuit,
  "Help the AI Choose": actionTerminal,
  "Three Coins": collectAndFinish,
}

const host = document.getElementById("game")!
const picker = document.getElementById("picker") as HTMLSelectElement
const file = document.getElementById("file") as HTMLInputElement
const title = document.getElementById("title")!

let mounted: MountedGame | null = null

function play(source: string, label: string): void {
  mounted?.dispose()
  const result = mountGame(host, { source, width: 1280 })
  mounted = result.runtime ? (result as MountedGame) : null
  /**
   * A handle for automated checking of this page.
   *
   * The pane a browser gives an unfocused window runs animation frames as
   * slowly as once a second, so driving the host by holding a key and waiting
   * measures the pane rather than the game. Stepping the runtime directly and
   * then letting the next frame paint tests the same host code - the paint,
   * the dialog DOM, the click handler - without depending on the clock.
   *
   * It belongs to this demonstration page, not to the package.
   */
  ;(window as unknown as { __ovGame: MountedGame | null }).__ovGame = mounted
  title.textContent = label
  if (!result.runtime) title.textContent = `${label} — would not load`
}

for (const name of Object.keys(BUNDLED)) {
  const option = document.createElement("option")
  option.value = name
  option.textContent = name
  picker.append(option)
}

picker.addEventListener("change", () => play(BUNDLED[picker.value], picker.value))

file.addEventListener("change", async () => {
  const chosen = file.files?.[0]
  if (!chosen) return
  // Read locally. Nothing is uploaded, and there is nowhere for it to go.
  play(await chosen.text(), chosen.name)
  file.value = ""
})

play(BUNDLED["Somewhere to Sleep"], "Somewhere to Sleep")
