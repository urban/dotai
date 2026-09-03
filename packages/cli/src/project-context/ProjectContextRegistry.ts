import { Effect, Schema } from "effect";

import { makeSchemaJsonCodec } from "../persistence/SchemaJsonFile";
import { NormalizedSourceSchema } from "../source/Source";

export const PROJECT_CONTEXT_REGISTRY_VERSION = 1 as const;

const isSafeRelativePath = (value: string): boolean => {
  const segments = value.split("/");

  return (
    value.length > 0 &&
    !value.startsWith("/") &&
    !value.includes("\\") &&
    segments.every(
      (segment) =>
        segment.length > 0 && segment !== "." && segment !== ".." && !segment.startsWith("."),
    )
  );
};

const doesNotContainRoutingMarkerLine = (value: string): boolean =>
  value
    .split(/\r\n|\n|\r/)
    .every(
      (line) => line !== "<!-- dotai context start -->" && line !== "<!-- dotai context end -->",
    );

export const ProjectSkillNameSchema = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
);

export const ProjectSkillDigestSchema = Schema.String.check(
  Schema.isPattern(/^sha256:[0-9a-f]{64}$/),
);

export const ProjectSkillSourcePathSchema = Schema.String.check(
  Schema.makeFilter(isSafeRelativePath, { expected: "a safe POSIX relative path" }),
);

export const ProjectSkillDescriptionSchema = Schema.String.check(
  Schema.isMaxLength(1024),
  Schema.makeFilter(doesNotContainRoutingMarkerLine, {
    expected: "a description without dotai context marker lines",
  }),
);

export const ProjectSkillRegistryEntrySchema = Schema.Struct({
  name: ProjectSkillNameSchema,
  sourcePath: ProjectSkillSourcePathSchema,
  description: ProjectSkillDescriptionSchema,
  draft: Schema.Boolean,
  sourceDigest: ProjectSkillDigestSchema,
});

export type ProjectSkillRegistryEntry = typeof ProjectSkillRegistryEntrySchema.Type;

export const ProjectContextRegistrySchema = Schema.Struct({
  version: Schema.Literal(PROJECT_CONTEXT_REGISTRY_VERSION),
  source: NormalizedSourceSchema,
  skills: Schema.Array(ProjectSkillRegistryEntrySchema),
});

export type ProjectContextRegistry = typeof ProjectContextRegistrySchema.Type;

export class ProjectContextRegistryInvalidError extends Schema.TaggedError<ProjectContextRegistryInvalidError>()(
  "ProjectContextRegistryInvalidError",
  {
    reason: Schema.String,
  },
) {}

const registryJson = makeSchemaJsonCodec({
  format: { space: 2, trailingNewline: true },
  schema: ProjectContextRegistrySchema,
});

const compareCodePoints = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const canonicalizeRegistry = (registry: ProjectContextRegistry): ProjectContextRegistry => ({
  source: registry.source,
  skills: registry.skills.toSorted((left, right) => compareCodePoints(left.name, right.name)),
  version: PROJECT_CONTEXT_REGISTRY_VERSION,
});

const findDuplicateName = (
  entries: ReadonlyArray<ProjectSkillRegistryEntry>,
): string | undefined => {
  const seen = new Set<string>();

  return entries.find((entry) => {
    if (seen.has(entry.name)) {
      return true;
    }
    seen.add(entry.name);
    return false;
  })?.name;
};

const validateUniqueNames = (
  registry: ProjectContextRegistry,
): Effect.Effect<ProjectContextRegistry, ProjectContextRegistryInvalidError> => {
  const duplicate = findDuplicateName(registry.skills);

  return duplicate === undefined
    ? Effect.succeed(canonicalizeRegistry(registry))
    : Effect.fail(
        ProjectContextRegistryInvalidError.make({
          reason: `Duplicate project skill name: ${duplicate}`,
        }),
      );
};

export const decodeProjectContextRegistry = (
  input: string,
): Effect.Effect<ProjectContextRegistry, ProjectContextRegistryInvalidError> =>
  registryJson.decode(input).pipe(
    Effect.mapError((error) => ProjectContextRegistryInvalidError.make({ reason: error.message })),
    Effect.flatMap(validateUniqueNames),
  );

export const encodeProjectContextRegistry = (
  registry: ProjectContextRegistry,
): Effect.Effect<string, ProjectContextRegistryInvalidError> =>
  validateUniqueNames(registry).pipe(
    Effect.flatMap((validated) =>
      registryJson
        .encode(validated)
        .pipe(
          Effect.mapError((error) =>
            ProjectContextRegistryInvalidError.make({ reason: error.message }),
          ),
        ),
    ),
  );
