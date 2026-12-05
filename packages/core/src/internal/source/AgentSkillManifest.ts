import { Effect, Schema } from "effect";
import * as Yaml from "effect/encoding/Yaml";

const AgentSkillFrontmatterSchema = Schema.Struct({
  description: Schema.String,
  metadata: Schema.optionalKey(
    Schema.Struct({
      dependencies: Schema.optionalKey(Schema.String.pipe(Schema.Array)),
      internal: Schema.optionalKey(Schema.Boolean),
    }).pipe(Schema.NullOr),
  ),
  name: Schema.String,
});

type AgentSkillFrontmatter = typeof AgentSkillFrontmatterSchema.Type;

export interface AgentSkillManifest {
  readonly description: string;
  readonly metadata: {
    readonly dependencies: ReadonlyArray<string>;
    readonly internal: boolean;
  };
  readonly name: string;
}

export class AgentSkillManifestDecodeError extends Schema.TaggedError<
  AgentSkillManifestDecodeError,
  { readonly brand: unique symbol }
>()("AgentSkillManifestDecodeError", {
  reason: Schema.String,
}) {}

const extractFrontmatter = (
  content: string,
): Effect.Effect<string, AgentSkillManifestDecodeError> => {
  const normalized = content.replace(/\r\n/g, "\n");

  if (!normalized.startsWith("---\n")) {
    return Effect.fail(
      AgentSkillManifestDecodeError.make({
        reason: "Expected YAML frontmatter delimited by --- at the top of SKILL.md.",
      }),
    );
  }

  const closingIndex = normalized.indexOf("\n---\n", 4);

  if (closingIndex === -1) {
    return Effect.fail(
      AgentSkillManifestDecodeError.make({
        reason: "Expected YAML frontmatter delimited by --- at the top of SKILL.md.",
      }),
    );
  }

  return Effect.succeed(normalized.slice(4, closingIndex + 1));
};

const parseYaml = (frontmatter: string): Effect.Effect<unknown, AgentSkillManifestDecodeError> =>
  Effect.fromResult(Yaml.parse(frontmatter)).pipe(
    Effect.mapError((error) =>
      AgentSkillManifestDecodeError.make({
        reason: `Invalid YAML frontmatter: ${String(error)}`,
      }),
    ),
  );

const normalizeManifest = (frontmatter: AgentSkillFrontmatter): AgentSkillManifest => ({
  description: frontmatter.description,
  metadata: {
    dependencies: frontmatter.metadata?.dependencies ?? [],
    internal: frontmatter.metadata?.internal ?? false,
  },
  name: frontmatter.name,
});

export const decodeAgentSkillManifest = Effect.fnUntraced(function* (
  content: string,
): Effect.fn.Return<AgentSkillManifest, AgentSkillManifestDecodeError> {
  const frontmatter = yield* extractFrontmatter(content);
  const yaml = yield* parseYaml(frontmatter);
  const decoded = yield* Schema.decodeUnknownEffect(AgentSkillFrontmatterSchema)(yaml).pipe(
    Effect.mapError((error) =>
      AgentSkillManifestDecodeError.make({
        reason: error.message,
      }),
    ),
  );

  return normalizeManifest(decoded);
});
