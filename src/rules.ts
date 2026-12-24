/**
 * The only thing in a game document that executes.
 *
 * It is a closed, typed event/condition/effect interpreter and it is meant to
 * stay small. There is no expression language, no arithmetic beyond `add`, no
 * loops, no recursion, no way to call out. A document cannot run a script
 * because there is nowhere to put one.
 *
 * That is a deliberate limit on what a game can be, accepted for a reason: the
 * documents this runs are written by language models as often as by people, a
 * game is meant to be something you hand to a stranger, and an interpreter
 * with an escape hatch is a program with an escape hatch. Everything here can
 * be read off the page and nothing here can surprise you.
 *
 * ORDER, BECAUSE IT IS OBSERVABLE. Events are processed in a defined sequence;
 * within one event, rules fire in the order the document declares them; within
 * one rule, effects apply in the order they are listed. A condition reads the
 * state as it stands when that rule is reached, so an earlier rule in the same
 * tick is visible to a later one. All of which means a document's behaviour is
 * a property of the document, not of the engine's iteration order.
 */

import type { CompiledGame, GameEvent } from "./types"
import type { Condition, Effect, EventSpec, Predicate, VariableValue } from "./schema"
import { clamp } from "./world"

/** The part of runtime state that rules may read and write. */
export interface RuleState {
  variables: Record<string, VariableValue>
  hidden: Set<string>
  activeDialog: string | null
  feedback: string | null
  finished: { outcome: "won" | "lost"; message?: string } | null
}

/** What a rule is responding to. */
export type Trigger =
  | { event: "start" }
  | { event: "trigger_enter"; triggerId: string; entityId: string }
  | { event: "trigger_exit"; triggerId: string; entityId: string }
  | { event: "choice"; dialogId: string; optionId: string }

function compare(left: VariableValue, op: Predicate["op"], right: VariableValue): boolean {
  switch (op) {
    case "eq":
      return left === right
    case "ne":
      return left !== right
    // Validation has already refused an ordering comparison on a non-integer,
    // so these only ever see numbers.
    case "lt":
      return (left as number) < (right as number)
    case "lte":
      return (left as number) <= (right as number)
    case "gt":
      return (left as number) > (right as number)
    case "gte":
      return (left as number) >= (right as number)
  }
}

/** Does this rule's `when` hold, given the state as it stands? */
export function holds(condition: Condition | undefined, state: RuleState): boolean {
  if (!condition) return true

  for (const predicate of condition.all ?? []) {
    if (!compare(state.variables[predicate.var], predicate.op, predicate.value)) return false
  }

  const any = condition.any
  if (any && any.length > 0) {
    const met = any.some((p) => compare(state.variables[p.var], p.op, p.value))
    if (!met) return false
  }

  return true
}

/** Does this rule listen for this trigger? */
export function matches(on: EventSpec, trigger: Trigger, playerId: string): boolean {
  if (on.event !== trigger.event) return false

  switch (on.event) {
    case "start":
      return true
    case "trigger_enter":
    case "trigger_exit": {
      const t = trigger as Extract<Trigger, { triggerId: string }>
      if (on.trigger_id !== t.triggerId) return false
      // `entity_id` omitted means the player, which is the only thing that
      // moves. Spelling it out would be noise in every document.
      return (on.entity_id ?? playerId) === t.entityId
    }
    case "choice": {
      const c = trigger as Extract<Trigger, { dialogId: string }>
      return on.dialog_id === c.dialogId && on.option_id === c.optionId
    }
  }
}

/**
 * Apply one effect.
 *
 * An effect against a terminal state does nothing: once `finish` has run the
 * game is over, and a later effect in the same list changing the score would
 * mean the recorded outcome and the recorded score came from different
 * moments.
 */
function apply(
  effect: Effect,
  state: RuleState,
  game: CompiledGame,
  events: GameEvent[],
  ruleId: string
): void {
  if (state.finished) return

  switch (effect.type) {
    case "set": {
      state.variables[effect.var] = effect.value
      break
    }
    case "add": {
      const spec = game.specs[effect.var]
      const current = Number(state.variables[effect.var])
      /**
       * Clamped at the declared bounds, not refused.
       *
       * A score with `max: 300` that is awarded 100 four times stops at 300.
       * The alternative - faulting - would turn an author's arithmetic slip
       * into an unplayable game, and the bound is the author saying what the
       * value means rather than asserting the arithmetic cannot exceed it.
       */
      const low = spec?.min ?? Number.MIN_SAFE_INTEGER
      const high = spec?.max ?? Number.MAX_SAFE_INTEGER
      state.variables[effect.var] = clamp(current + effect.value, low, high)
      break
    }
    case "open_dialog": {
      state.activeDialog = effect.dialog_id
      break
    }
    case "close_dialog": {
      state.activeDialog = null
      break
    }
    case "feedback": {
      state.feedback = effect.message
      break
    }
    case "show": {
      state.hidden.delete(effect.entity_id)
      break
    }
    case "hide": {
      state.hidden.add(effect.entity_id)
      break
    }
    case "finish": {
      state.finished = { outcome: effect.outcome, message: effect.message }
      state.activeDialog = null
      events.push({ kind: "finished", outcome: effect.outcome })
      break
    }
  }

  events.push({ kind: "effect", effect, rule: ruleId })
}

/**
 * Run every rule that answers this trigger, in document order.
 *
 * Returns nothing: the state object is the result. Effects are recorded into
 * `events` so a host can show what happened without re-deriving it.
 */
export function fire(
  trigger: Trigger,
  state: RuleState,
  game: CompiledGame,
  events: GameEvent[]
): void {
  for (const rule of game.rules) {
    if (state.finished) return
    if (!matches(rule.on, trigger, game.player.id)) continue
    if (!holds(rule.when, state)) continue
    for (const effect of rule.do ?? []) {
      apply(effect, state, game, events, rule.id)
      if (state.finished) break
    }
  }
}
