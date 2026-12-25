import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { decodeAgentSkillManifest } from "../src/internal/source/AgentSkillManifest.js";

describe("shared source and manifest boundaries", () => {
  it.effect("decodes quoted, folded, and literal Agent Skills descriptions", () =>
    Effect.gen(function* () {
      const quoted = yield* decodeAgentSkillManifest(
        [
          "---",
          "name: quoted-skill",
          'description: "A quoted: description"',
          "metadata:",
          "  dependencies: [effect-core, effect-schema]",
          "  internal: true",
          "---",
          "",
        ].join("\n"),
      );
      const folded = yield* decodeAgentSkillManifest(
        [
          "---",
          "name: folded-skill",
          "description: >",
          "  First folded line",
          "  and its continuation.",
          "---",
          "",
        ].join("\n"),
      );
      const literal = yield* decodeAgentSkillManifest(
        [
          "---",
          "name: literal-skill",
          "description: |",
          "  First literal line",
          "  second literal line.",
          "---",
          "",
        ].join("\n"),
      );

      expect(quoted).toEqual({
        description: "A quoted: description",
        metadata: {
          dependencies: ["effect-core", "effect-schema"],
          internal: true,
        },
        name: "quoted-skill",
      });
      expect(folded.description).toBe("First folded line and its continuation.\n");
      expect(folded.metadata).toEqual({ dependencies: [], internal: false });
      expect(literal.description).toBe("First literal line\nsecond literal line.\n");
    }),
  );

  it.effect("maps YAML defects and schema failures to manifest decode failures", () =>
    Effect.gen(function* () {
      const yamlError = yield* decodeAgentSkillManifest(
        ["---", "name: broken", "description: [unterminated", "---", ""].join("\n"),
      ).pipe(Effect.flip);
      const schemaError = yield* decodeAgentSkillManifest(
        ["---", "name: broken", "description: 42", "---", ""].join("\n"),
      ).pipe(Effect.flip);

      expect(yamlError._tag).toBe("AgentSkillManifestDecodeError");
      expect(yamlError.reason).toContain("Invalid YAML frontmatter");
      expect(schemaError._tag).toBe("AgentSkillManifestDecodeError");
      expect(schemaError.reason).toContain("description");
    }),
  );
});
