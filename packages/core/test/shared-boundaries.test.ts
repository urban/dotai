import { describe, expect, it, layer } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";

import { decodeAgentSkillManifest } from "../src/internal/source/AgentSkillManifest";
import { makeSchemaJsonCodec, replaceFile } from "../src/internal/persistence/SchemaJsonFile";
import { NormalizedSourceSchema } from "../src/internal/source/Source";
import { bunCoreLayer } from "./dotai-test-kit";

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

  it.effect("decodes normalized source variants through their shared schema", () =>
    Effect.gen(function* () {
      const decode = Schema.decodeUnknownEffect(NormalizedSourceSchema);

      expect(yield* decode({ _tag: "LocalSource", filepath: "/workspace" })).toEqual({
        _tag: "LocalSource",
        filepath: "/workspace",
      });
      expect(
        yield* decode({
          _tag: "GitSource",
          URL: "https://example.com/skills.git",
          ref: "main",
        }),
      ).toEqual({
        _tag: "GitSource",
        URL: "https://example.com/skills.git",
        ref: "main",
      });
    }),
  );

  it.effect("preserves compact JSON compatibility and supports formatted registry JSON", () =>
    Effect.gen(function* () {
      const State = Schema.Struct({
        names: Schema.Array(Schema.String),
        version: Schema.Literal(1),
      });
      const state = { names: ["alpha", "beta"], version: 1 } satisfies typeof State.Type;
      const compact = makeSchemaJsonCodec({ schema: State });
      const formatted = makeSchemaJsonCodec({
        format: { space: 2, trailingNewline: true },
        schema: State,
      });

      expect(yield* compact.encode(state)).toBe('{"names":["alpha","beta"],"version":1}\n');
      expect(yield* formatted.encode(state)).toBe(
        '{\n  "names": [\n    "alpha",\n    "beta"\n  ],\n  "version": 1\n}\n',
      );
      expect(yield* compact.decode('{"names":["alpha","beta"],"version":1}\n')).toEqual(state);
    }),
  );

  layer(bunCoreLayer)("atomic JSON replacement", (platformIt) => {
    platformIt.effect("replaces through a temporary file and removes the temporary path", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const directory = yield* fileSystem.makeTempDirectory({ prefix: "dotai-schema-json-" });
        const filePath = `${directory}/state.json`;

        yield* replaceFile({
          contents: '{"version":1}\n',
          filePath,
          fileSystem,
        });

        expect(yield* fileSystem.readFileString(filePath)).toBe('{"version":1}\n');
        expect(yield* fileSystem.exists(`${filePath}.tmp`)).toBe(false);
      }),
    );
  });
});
