/**
 * Drawing a game frame with the renderer that draws the films.
 *
 * WHAT THIS IS NOT. The first design for this adapter built a synthetic
 * one-scene GeoStory document every frame and passed it to `renderFrame`, with
 * machinery around it to allow one in-flight draw per host, drop obsolete
 * frames and suppress stale draws after a reset. None of that was necessary.
 * `renderFrame` is asynchronous only because it fetches basemap tiles, and a
 * game has no basemap.
 *
 * Underneath it, Motion exports `drawAnnotations` and `drawAnnotationLabels`
 * directly. Both are synchronous, both take `project: null` - which exists
 * precisely because canvas-space annotations need no camera - and neither has
 * ever needed a document. So the adapter is a coordinate conversion and two
 * function calls, and a game frame costs what the geometry costs.
 *
 * Measured against Motion 0.8.0 before this was written: a six-primitive frame
 * at 1280×720 took 0.3 ms at the median, a hundred primitives 2.0 ms, three
 * hundred 5.6 ms, against a 16.7 ms budget at sixty frames a second. The
 * parking documentary this whole idea came from already draws up to 175 canvas
 * primitives per frame and renders a complete video, which is the same
 * workload arriving from the other direction.
 *
 * TWO THINGS THE RENDERER WANTS THAT A DOCUMENT NEVER MENTIONS.
 *
 * `space: "canvas"` on every annotation. A GeoStory gets it from
 * `settings.default_space` by way of `withSpaces`, which runs over a document;
 * there is no document here, so the adapter sets it per annotation. Without it
 * the renderer looks for a camera, finds none, and draws nothing at all.
 *
 * A scene. Motion decides whether an annotation is on screen by looking for a
 * scene that lists it, so a game supplies one scene that lists everything
 * visible, spanning all of time. Hiding something means leaving it out of the
 * array, not out of the scene.
 */

import {
  DEFAULT_THEME,
  drawAnnotations,
  drawAnnotationLabels,
  type Theme,
} from "@openverb/motion"
import type { CompiledGame, GameSnapshot } from "../types"
import type { Visual } from "../schema"

/** A frame to draw into, in device pixels. */
export interface Frame {
  width: number
  height: number
}

/**
 * The scene window. One scene, everything in it, all of time.
 *
 * `end` is a large finite number rather than `Infinity` because the renderer
 * subtracts it to work out a fade-out and `Infinity - n` is still `Infinity`,
 * which is not a number a canvas can take an alpha from.
 */
const FOREVER = 1e9

/**
 * The instant the frame is drawn at.
 *
 * Constant, and not the game's tick. Motion fades an annotation in over the
 * first half-second of its window and out over the last; drawing at a fixed
 * second inside a window that spans all of time means everything is at full
 * opacity and nothing animates itself behind the simulation's back. A game's
 * motion comes from its state changing, not from the renderer's clock.
 */
const NOW = 1

type Annotation = Record<string, unknown>

/** Where a world coordinate falls, as a percentage of the frame. */
function converter(game: CompiledGame) {
  const { width, height } = game.world
  return {
    x: (value: number) => (value / width) * 100,
    y: (value: number) => (value / height) * 100,
    /**
     * A radius as a percentage of the frame's shorter side, which is how the
     * renderer reads one in canvas space. The world is 16:9, so its height is
     * its shorter side too and a circle stays round.
     */
    r: (value: number) => (value / height) * 100,
  }
}

/** One shape, moved to where its entity is and converted to frame percentages. */
function annotationFor(
  entityId: string,
  x: number,
  y: number,
  visual: Visual,
  to: ReturnType<typeof converter>
): Annotation | null {
  const geometry = visual.geometry
  if (!geometry) return null

  const place = (pair: unknown): [number, number] => {
    const [lx, ly] = pair as [number, number]
    return [to.x(x + lx), to.y(y + ly)]
  }

  let converted: { type: string; coordinates: unknown }
  switch (geometry.type) {
    case "Point":
      converted = { type: "Point", coordinates: place(geometry.coordinates) }
      break
    case "LineString":
      converted = {
        type: "LineString",
        coordinates: (geometry.coordinates as unknown[]).map(place),
      }
      break
    case "Polygon":
      converted = {
        type: "Polygon",
        coordinates: (geometry.coordinates as unknown[][]).map((ring) => ring.map(place)),
      }
      break
    default:
      return null
  }

  const annotation: Annotation = {
    // `entity:visual`, which is why a colon is refused in either id.
    id: `${entityId}:${visual.id}`,
    kind: visual.kind,
    space: "canvas",
    geometry: converted,
  }

  // Only a text shape carries a label. Motion draws a label on anything that
  // has one, so putting a name on a wall would write the name across the wall.
  if (visual.kind === "text" && visual.label !== undefined) {
    annotation.label = visual.label
    if (visual.emphasis !== undefined) annotation.emphasis = visual.emphasis
  }
  if (visual.radius !== undefined) annotation.radius = to.r(visual.radius)
  if (visual.style !== undefined) annotation.style = visual.style

  return annotation
}

/**
 * Everything on screen this tick, in paint order.
 *
 * Exported because it is the honest unit of the adapter: a host that wants to
 * draw with something other than Motion can take this and read it, and a test
 * can assert on it without a canvas.
 */
export function annotationsFor(game: CompiledGame, snapshot: GameSnapshot): Annotation[] {
  const to = converter(game)
  const where = new Map(snapshot.entities.map((e) => [e.id, e]))
  const out: Annotation[] = []

  for (const entity of game.painted) {
    const placed = where.get(entity.id)
    if (!placed || placed.hidden) continue
    for (const visual of entity.visuals) {
      const annotation = annotationFor(entity.id, placed.x, placed.y, visual, to)
      if (annotation) out.push(annotation)
    }
  }

  return out
}

export interface DrawOptions {
  theme?: Theme
  /** Painted under everything. Defaults to the world's own background. */
  background?: string
}

/**
 * Draw one frame of a game into a 2D context.
 *
 * Synchronous, and returns nothing a caller has to wait for or cancel.
 */
export function drawGame(
  context: CanvasRenderingContext2D,
  game: CompiledGame,
  snapshot: GameSnapshot,
  frame: Frame,
  options: DrawOptions = {}
): void {
  const theme = options.theme ?? DEFAULT_THEME
  const annotations = annotationsFor(game, snapshot)
  const scenes = [
    {
      id: "game",
      start: 0,
      end: FOREVER,
      annotationIds: annotations.map((a) => String(a.id)),
    },
  ]

  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
  const background = options.background ?? game.world.background
  if (background) {
    context.fillStyle = background
    context.fillRect(0, 0, frame.width, frame.height)
  } else {
    context.clearRect(0, 0, frame.width, frame.height)
  }

  /**
   * The renderer's own type scale is relative to a 1080-tall frame, so a game
   * drawn into a small canvas gets small text rather than text that overflows.
   */
  const scale = Math.max(0.5, frame.height / 1080)

  // Zoom is 0: it only matters for a circle given a radius in metres, which
  // is a geographic idea and cannot occur in a game.
  drawAnnotations(context, annotations as never, scenes, NOW, null, scale, 0, frame, theme)
  drawAnnotationLabels(context, annotations as never, scenes, NOW, null, scale, 0, frame, theme)
}
