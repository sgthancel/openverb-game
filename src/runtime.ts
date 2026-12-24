/**
 * The loop.
 *
 * A game advances in whole ticks of a fixed size, and the only thing that
 * makes one happen is a caller asking for it. There is no clock in here, no
 * `requestAnimationFrame`, no `Date.now`, no randomness. The browser host owns
 * the wall clock and converts elapsed time into a number of ticks; a test or a
 * CLI steps it by hand. That is what lets the same input produce the same game
 * in a browser and in CI, and it is the whole reason the loop is shaped this
 * way rather than taking a delta.
 *
 * ONE TICK, IN ORDER:
 *
 *   1. Read the input for this tick.
 *   2. If no dialog is open, turn held directions into a displacement.
 *   3. Sweep it past the solids and the world's edges.
 *   4. Work out which triggers are now overlapped; emit exits, then entries.
 *   5. Run the rules for those, then for a choice if one was made.
 *   6. Freeze a snapshot.
 *
 * Exits before entries, so a player stepping straight from one trigger into
 * another leaves the first before arriving at the second, which is the order
 * anyone reasoning about it would assume. Both sorted by id, so two triggers
 * entered on the same tick fire in an order that does not depend on how the
 * document happened to be ordered.
 *
 * WHAT A MODAL DOES. An open dialog stops movement but not time: ticks keep
 * advancing, because the choice has to arrive on some tick. A choice made on
 * the same tick a dialog opened is not accepted - the player cannot have seen
 * it yet, and accepting it would let one keypress answer a question that was
 * not on screen when it was pressed.
 */

import { overlapping, resolve, type Obstacle } from "./collide"
import { fire, type RuleState, type Trigger } from "./rules"
import type {
  CompiledGame,
  Directions,
  DialogView,
  EntityState,
  GameEvent,
  GameSnapshot,
  GameStatus,
  Outcome,
  TickInput,
} from "./types"
import type { VariableValue } from "./schema"
import { diagonal, fromMilli, type Box, type Milli } from "./world"

const NO_DIRECTIONS: Directions = { up: false, down: false, left: false, right: false }

export interface GameRuntime {
  getSnapshot(): GameSnapshot
  step(input?: TickInput): GameSnapshot
  pause(): void
  resume(): void
  reset(): void
  subscribe(listener: (snapshot: GameSnapshot) => void): () => void
  readonly game: CompiledGame
}

export function createGame(game: CompiledGame): GameRuntime {
  /* -- Mutable state, all of it, in one place -------------------------- */

  let tick = 0
  let status: GameStatus = "running"
  let playerBox: Box = game.player.body!.box
  let previousOverlap = new Set<string>()
  let outcome: Outcome | null = null
  let snapshot: GameSnapshot
  let state: RuleState
  /** The tick a dialog opened on, so a choice cannot answer it immediately. */
  let dialogOpenedAt = -1

  const listeners = new Set<(snapshot: GameSnapshot) => void>()

  const solidsNow = (): Obstacle[] =>
    game.solids
      .filter((e) => !state.hidden.has(e.id))
      .map((e) => ({ id: e.id, box: e.body!.box }))

  const triggersNow = (): Obstacle[] =>
    game.triggers
      .filter((e) => !state.hidden.has(e.id))
      .map((e) => ({ id: e.id, box: e.trigger!.box }))

  function dialogView(): DialogView | null {
    if (!state.activeDialog) return null
    const dialog = game.dialogs.find((d) => d.id === state.activeDialog)
    return dialog ? { ...dialog, options: dialog.options } : null
  }

  function entityStates(): EntityState[] {
    return game.entities.map((entity) => {
      const isPlayer = entity.id === game.player.id
      const x = isPlayer ? playerBox.left - (game.player.body!.box.left - game.player.start.x) : entity.start.x
      const y = isPlayer ? playerBox.top - (game.player.body!.box.top - game.player.start.y) : entity.start.y
      return {
        id: entity.id,
        x: fromMilli(x),
        y: fromMilli(y),
        hidden: state.hidden.has(entity.id),
      }
    })
  }

  function freeze(events: GameEvent[]): GameSnapshot {
    snapshot = Object.freeze({
      tick,
      status,
      variables: Object.freeze({ ...state.variables }) as Readonly<Record<string, VariableValue>>,
      entities: Object.freeze(entityStates()),
      activeDialog: dialogView(),
      feedback: state.feedback,
      outcome,
      events: Object.freeze(events),
    }) as GameSnapshot
    return snapshot
  }

  function settle(events: GameEvent[]): void {
    if (state.finished && !outcome) {
      outcome = { outcome: state.finished.outcome, message: state.finished.message, tick }
      status = state.finished.outcome
      if (state.finished.message) state.feedback = state.finished.message
    }
  }

  function start(): void {
    tick = 0
    status = "running"
    playerBox = game.player.body!.box
    previousOverlap = new Set()
    outcome = null
    dialogOpenedAt = -1
    state = {
      variables: { ...game.initialVariables },
      hidden: new Set(game.entities.filter((e) => e.startsHidden).map((e) => e.id)),
      activeDialog: null,
      feedback: null,
      finished: null,
    }

    const events: GameEvent[] = [{ kind: "start" }]
    fire({ event: "start" }, state, game, events)
    if (state.activeDialog) dialogOpenedAt = tick
    settle(events)

    /**
     * Triggers the player is already standing in count as entered.
     *
     * Not doing this would make "start on the trigger" behave differently from
     * "walk onto the trigger", which is a distinction no author asked for.
     */
    previousOverlap = overlapping(playerBox, triggersNow())
    for (const id of [...previousOverlap].sort()) {
      if (state.finished) break
      const trigger: Trigger = { event: "trigger_enter", triggerId: id, entityId: game.player.id }
      events.push({ kind: "trigger_enter", triggerId: id, entityId: game.player.id })
      fire(trigger, state, game, events)
    }
    if (state.activeDialog && dialogOpenedAt < 0) dialogOpenedAt = tick
    settle(events)
    freeze(events)
  }

  function displacement(held: Directions): { dx: Milli; dy: Milli } {
    const controller = game.player.controller
    if (!controller) return { dx: 0, dy: 0 }

    // Opposite directions cancel, so holding left and right stands still.
    const x = (held.right ? 1 : 0) - (held.left ? 1 : 0)
    const y = (held.down ? 1 : 0) - (held.up ? 1 : 0)
    if (x === 0 && y === 0) return { dx: 0, dy: 0 }

    const step = x !== 0 && y !== 0 ? diagonal(controller.step) : controller.step
    return { dx: x * step, dy: y * step }
  }

  function step(input: TickInput = {}): GameSnapshot {
    if (status !== "running") return snapshot

    const events: GameEvent[] = []
    const held: Directions = { ...NO_DIRECTIONS, ...(input.directions ?? {}) }
    const modalOnEntry = state.activeDialog
    // A choice may only answer a dialog that was already on screen.
    const choosable = modalOnEntry !== null && dialogOpenedAt < tick

    /* 2-3. Move, unless a dialog has the player's attention. */
    if (!modalOnEntry) {
      const { dx, dy } = displacement(held)
      if (dx !== 0 || dy !== 0) {
        const result = resolve(playerBox, dx, dy, solidsNow(), game.world)
        playerBox = result.box
        for (const by of result.blockedBy) events.push({ kind: "blocked", by })
      }
    }

    /* 4-5. Triggers. */
    const nowOverlap = overlapping(playerBox, triggersNow())

    const exited = [...previousOverlap].filter((id) => !nowOverlap.has(id)).sort()
    const entered = [...nowOverlap].filter((id) => !previousOverlap.has(id)).sort()
    previousOverlap = nowOverlap

    for (const id of exited) {
      if (state.finished) break
      events.push({ kind: "trigger_exit", triggerId: id, entityId: game.player.id })
      fire({ event: "trigger_exit", triggerId: id, entityId: game.player.id }, state, game, events)
    }
    for (const id of entered) {
      if (state.finished) break
      events.push({ kind: "trigger_enter", triggerId: id, entityId: game.player.id })
      fire({ event: "trigger_enter", triggerId: id, entityId: game.player.id }, state, game, events)
    }

    /* A choice, if one was made and the dialog it answers is the open one. */
    const choice = input.choice
    if (choice && !state.finished) {
      if (choosable && choice.dialogId === modalOnEntry) {
        events.push({ kind: "choice", dialogId: choice.dialogId, optionId: choice.optionId })
        fire(
          { event: "choice", dialogId: choice.dialogId, optionId: choice.optionId },
          state,
          game,
          events
        )
      }
      // A choice for a dialog that is not open is dropped in silence. It is
      // what a stale click from a closing dialog looks like, and reporting it
      // would mean a host had to filter its own race.
    }

    if (state.activeDialog && state.activeDialog !== modalOnEntry) dialogOpenedAt = tick
    if (!state.activeDialog) dialogOpenedAt = -1

    tick += 1
    settle(events)
    const next = freeze(events)
    for (const listener of listeners) {
      // A host that throws is a host's problem; it must not stop the others
      // or corrupt a tick that has already happened.
      try {
        listener(next)
      } catch {
        /* ignored on purpose */
      }
    }
    return next
  }

  start()

  return {
    get game() {
      return game
    },
    getSnapshot: () => snapshot,
    step,
    pause: () => {
      if (status === "running") status = "paused"
      freeze([])
    },
    resume: () => {
      if (status === "paused") status = "running"
      freeze([])
    },
    reset: () => {
      start()
      for (const listener of listeners) {
        try {
          listener(snapshot)
        } catch {
          /* ignored on purpose */
        }
      }
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
