/**
 * The JSON Schema, generated from the capability registry.
 *
 * Written rather than hand-maintained for the reason the registry exists at
 * all: a schema that lists an effect the interpreter does not run is a schema
 * that lies, and a hand-kept copy of a list that is already recorded in code
 * will eventually be a hand-kept copy of an old list.
 *
 * It is deliberately not the whole of validation. A schema can say that
 * `effect.type` is one of eight strings; it cannot say that the dialog_id
 * names a dialog that exists, that the player is not inside a wall, or that
 * some rule somewhere finishes the game. Those live in `validate.ts` and
 * always will. This exists so an editor can offer completions and an authoring
 * tool can check the shape before it checks the sense.
 *
 * `--check` fails if the file on disk is not what this would write, which is
 * what keeps it honest in CI.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import {
  COMPARISON_CAPABILITIES,
  EFFECT_CAPABILITIES,
  EVENT_CAPABILITIES,
  STYLE_CAPABILITIES,
  VARIABLE_CAPABILITIES,
  VISUAL_CAPABILITIES,
  CAPABILITIES,
  type Capability,
} from "../dist/capabilities.js"
import { LIMITS, TICK_RATE } from "../dist/schema.js"

const works = (list: Capability[]) => list.filter((e) => e.run).map((e) => e.name)

const ID = "^[A-Za-z0-9_-]+$"
const point = {
  type: "array",
  minItems: 2,
  maxItems: 2,
  items: { type: "number" },
  description: "[x, y] in logical world units. Not degrees, not percentages.",
}

const schema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://openverb.org/schema/game-1.0.0.json",
  title: "OpenVerb game document",
  description:
    `Generated from @openverb/game ${CAPABILITIES.version}. This checks the shape of a ` +
    "document, not whether it is a playable game: references between ids, " +
    "reachability, and whether anything ever finishes are checked by " +
    "validateGameDocument and cannot be expressed here.",
  type: "object",
  required: ["name", "version", "profile", "game", "world", "settings", "entities"],
  additionalProperties: true,
  properties: {
    name: { type: "string", minLength: 1 },
    version: { type: "string", minLength: 1 },
    profile: { const: "game" },
    game: {
      type: "object",
      required: ["title"],
      properties: {
        title: { type: "string", minLength: 1 },
        description: { type: "string" },
        author: { type: "string" },
        instructions: { type: "string" },
        status_variables: {
          type: "array",
          items: { type: "string" },
          description: "Variables a host should put on screen, in order.",
        },
      },
    },
    world: {
      type: "object",
      required: ["width", "height"],
      properties: {
        width: { type: "number", exclusiveMinimum: 0, maximum: LIMITS.worldUnits },
        height: { type: "number", exclusiveMinimum: 0, maximum: LIMITS.worldUnits },
        background: { type: "string" },
      },
      description: "Must be 16:9. Canvas space is percentages of the host's frame, so anything else stretches.",
    },
    settings: {
      type: "object",
      required: ["player_id"],
      properties: {
        player_id: { type: "string", pattern: ID },
        tick_rate: { const: TICK_RATE },
      },
    },
    variables: {
      type: "object",
      maxProperties: LIMITS.variables,
      additionalProperties: {
        type: "object",
        required: ["type", "initial"],
        properties: {
          type: { enum: works(VARIABLE_CAPABILITIES) },
          initial: { type: ["number", "boolean", "string"] },
          min: { type: "integer" },
          max: { type: "integer" },
        },
      },
    },
    entities: {
      type: "array",
      maxItems: LIMITS.entities,
      items: {
        type: "object",
        required: ["id", "position"],
        properties: {
          id: { type: "string", pattern: ID },
          position: point,
          z: { type: "integer" },
          hidden: { type: "boolean" },
          body: {
            type: "object",
            required: ["kind", "bounds"],
            properties: {
              kind: { enum: ["solid", "dynamic"] },
              bounds: {
                type: "array",
                minItems: 4,
                maxItems: 4,
                items: { type: "number" },
                description: "[offsetX, offsetY, width, height], relative to the entity's anchor.",
              },
            },
          },
          trigger: {
            type: "object",
            required: ["bounds"],
            properties: {
              bounds: { type: "array", minItems: 4, maxItems: 4, items: { type: "number" } },
            },
          },
          controller: {
            type: "object",
            required: ["kind", "speed"],
            properties: {
              kind: { const: "top_down" },
              speed: { type: "number", exclusiveMinimum: 0, maximum: LIMITS.speed },
            },
          },
          visuals: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "kind"],
              properties: {
                id: { type: "string", pattern: ID },
                kind: { enum: works(VISUAL_CAPABILITIES) },
                label: { type: "string", maxLength: LIMITS.stringLength },
                emphasis: { type: "string" },
                radius: { type: "number", exclusiveMinimum: 0 },
                geometry: {
                  type: "object",
                  required: ["type", "coordinates"],
                  properties: {
                    type: { enum: ["Point", "LineString", "Polygon"] },
                    coordinates: {},
                  },
                },
                style: {
                  type: "object",
                  description: `Keys this renderer honours: ${works(STYLE_CAPABILITIES).join(", ")}. Anything else is accepted and ignored.`,
                  additionalProperties: true,
                },
              },
            },
          },
        },
      },
    },
    dialogs: {
      type: "array",
      maxItems: LIMITS.dialogs,
      items: {
        type: "object",
        required: ["id", "prompt", "options"],
        properties: {
          id: { type: "string", pattern: ID },
          title: { type: "string" },
          prompt: { type: "string", minLength: 1, maxLength: LIMITS.stringLength },
          options: {
            type: "array",
            minItems: 1,
            maxItems: LIMITS.options,
            items: {
              type: "object",
              required: ["id", "label"],
              properties: {
                id: { type: "string", pattern: ID },
                label: { type: "string", minLength: 1 },
              },
            },
          },
        },
      },
    },
    rules: {
      type: "array",
      maxItems: LIMITS.rules,
      items: {
        type: "object",
        required: ["id", "on", "do"],
        properties: {
          id: { type: "string", pattern: ID },
          on: {
            type: "object",
            required: ["event"],
            properties: {
              event: { enum: works(EVENT_CAPABILITIES) },
              trigger_id: { type: "string", pattern: ID },
              entity_id: { type: "string", pattern: ID },
              dialog_id: { type: "string", pattern: ID },
              option_id: { type: "string", pattern: ID },
            },
          },
          when: {
            type: "object",
            properties: {
              all: { type: "array", maxItems: LIMITS.predicatesPerRule, items: { $ref: "#/$defs/predicate" } },
              any: { type: "array", maxItems: LIMITS.predicatesPerRule, items: { $ref: "#/$defs/predicate" } },
            },
          },
          do: {
            type: "array",
            maxItems: LIMITS.effectsPerRule,
            items: {
              type: "object",
              required: ["type"],
              properties: {
                type: { enum: works(EFFECT_CAPABILITIES) },
                var: { type: "string" },
                value: { type: ["number", "boolean", "string"] },
                dialog_id: { type: "string", pattern: ID },
                entity_id: { type: "string", pattern: ID },
                message: { type: "string", maxLength: LIMITS.stringLength },
                outcome: { enum: ["won", "lost"] },
              },
            },
          },
        },
      },
    },
    attribution: { type: "array", items: { type: "string" } },
  },
  $defs: {
    predicate: {
      type: "object",
      required: ["var", "op", "value"],
      properties: {
        var: { type: "string" },
        op: { enum: works(COMPARISON_CAPABILITIES) },
        value: { type: ["number", "boolean", "string"] },
      },
    },
  },
}

const text = JSON.stringify(schema, null, 2) + "\n"
const path = "schema/game.schema.json"

if (process.argv.includes("--check")) {
  let current = ""
  try {
    current = readFileSync(path, "utf8")
  } catch {
    console.error(`${path} is missing. Run \`npm run schema\`.`)
    process.exit(1)
  }
  if (current !== text) {
    console.error(`${path} is out of date with the capability registry. Run \`npm run schema\`.`)
    process.exit(1)
  }
  console.log(`${path} matches the registry.`)
} else {
  mkdirSync("schema", { recursive: true })
  writeFileSync(path, text)
  console.log(`${path} written (${text.length} bytes)`)
}
