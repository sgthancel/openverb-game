/**
 * The shapes the runtime passes around.
 *
 * Separated from `schema.ts` on purpose: that file is the document, this one
 * is the machine. A document is authored and may be wrong; these are built
 * from a document that has already been checked, and are frozen.
 */

import type {
  BodySpec,
  Bounds,
  Dialog,
  Effect,
  GameDocument,
  GameMeta,
  Rule,
  VariableSpec,
  VariableValue,
  Visual,
} from "./schema"
import type { Box, Milli } from "./world"

export interface CompiledEntity {
  readonly id: string
  /** Where it was declared, used to break a tie in paint order. */
  readonly order: number
  readonly z: number
  readonly startsHidden: boolean
  readonly position: readonly [number, number]
  readonly start: { readonly x: Milli; readonly y: Milli }
  readonly body: (Readonly<BodySpec> & { readonly box: Box }) | null
  readonly trigger: { readonly bounds: Bounds; readonly box: Box } | null
  readonly controller: {
    readonly kind: "top_down"
    readonly speed: number
    /** Milliunits travelled in one tick on a cardinal direction. */
    readonly step: Milli
  } | null
  readonly visuals: readonly Readonly<Visual>[]
}

export interface CompiledRule extends Rule {
  readonly order: number
}

export interface CompiledWorld {
  readonly width: number
  readonly height: number
  readonly background?: string
  readonly widthMilli: Milli
  readonly heightMilli: Milli
}

export interface CompiledGame {
  readonly document: GameDocument
  readonly meta: GameMeta
  readonly world: CompiledWorld
  readonly tickRate: number
  readonly player: CompiledEntity
  readonly entities: readonly CompiledEntity[]
  /** Paint order: z ascending, then declaration order. */
  readonly painted: readonly CompiledEntity[]
  readonly solids: readonly CompiledEntity[]
  readonly triggers: readonly CompiledEntity[]
  readonly byId: ReadonlyMap<string, CompiledEntity>
  readonly dialogs: readonly Readonly<Dialog>[]
  readonly rules: readonly CompiledRule[]
  readonly specs: Readonly<Record<string, VariableSpec>>
  readonly initialVariables: Readonly<Record<string, VariableValue>>
}

export type GameStatus = "running" | "paused" | "won" | "lost" | "faulted"

export interface Directions {
  up: boolean
  down: boolean
  left: boolean
  right: boolean
}

export interface TickInput {
  directions?: Partial<Directions>
  /** At most one is accepted per tick, and only for the dialog on screen. */
  choice?: { dialogId: string; optionId: string }
}

/** Where an entity is and whether it is drawn, this tick. */
export interface EntityState {
  readonly id: string
  /** Logical units, converted from the authoritative integers for rendering. */
  readonly x: number
  readonly y: number
  readonly hidden: boolean
}

export interface DialogView {
  readonly id: string
  readonly title?: string
  readonly prompt: string
  readonly options: readonly { readonly id: string; readonly label: string }[]
}

export interface Outcome {
  readonly outcome: "won" | "lost"
  readonly message?: string
  readonly tick: number
}

/** What happened on a tick, in the order it happened. */
export type GameEvent =
  | { kind: "start" }
  | { kind: "trigger_enter"; triggerId: string; entityId: string }
  | { kind: "trigger_exit"; triggerId: string; entityId: string }
  | { kind: "choice"; dialogId: string; optionId: string }
  | { kind: "blocked"; by: string }
  | { kind: "effect"; effect: Effect; rule: string }
  | { kind: "finished"; outcome: "won" | "lost" }

export interface GameSnapshot {
  readonly tick: number
  readonly status: GameStatus
  readonly variables: Readonly<Record<string, VariableValue>>
  readonly entities: readonly EntityState[]
  readonly activeDialog: DialogView | null
  readonly feedback: string | null
  readonly outcome: Outcome | null
  /** Events produced by the tick that made this snapshot. */
  readonly events: readonly GameEvent[]
}
