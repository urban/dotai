import { Effect, Schema } from "effect";
import { DescriptionSchema, SkillNameSchema, SnapshotSchema } from "../source/SkillSnapshot";

export const PROJECT_CONTEXT_REGISTRY_VERSION = 2;
export const ProjectSkillNameSchema = SkillNameSchema;
export const ProjectSkillDescriptionSchema = DescriptionSchema.check(
  Schema.makeFilter(
    (value) =>
      value
        .split(/\r\n|\n|\r/u)
        .every(
          (line) =>
            line !== "<!-- dotai context start -->" && line !== "<!-- dotai context end -->",
        ),
    { expected: "a description without dotai context marker lines" },
  ),
);
export const ProjectSkillRegistryEntrySchema = Schema.Struct({
  name: SkillNameSchema,
  description: ProjectSkillDescriptionSchema,
  draft: Schema.Boolean,
  catalog: Schema.Literals(["source", "registry"]),
  snapshot: SnapshotSchema,
});
export type ProjectSkillRegistryEntry = typeof ProjectSkillRegistryEntrySchema.Type;
export const ProjectContextRegistrySchema = Schema.Struct({
  version: Schema.Literal(2),
  skills: Schema.Array(ProjectSkillRegistryEntrySchema),
});
export type ProjectContextRegistry = typeof ProjectContextRegistrySchema.Type;
export class ProjectContextRegistryInvalidError extends Schema.TaggedError<
  ProjectContextRegistryInvalidError,
  { readonly brand: unique symbol }
>()("ProjectContextRegistryInvalidError", { reason: Schema.String }) {}
export const contextRecreationGuidance =
  "Only context v2 is supported. Preserve local edits and a Git/other backup; inspect and explicitly clear only old owned context toolboxes, the old manifest, and managed route section. Preserve unrelated AGENTS.md content and unmanaged files, then recreate with dotai context add. No automatic conversion is performed.";
const validate = Effect.fnUntraced(function* (registry: ProjectContextRegistry) {
  const names = new Set<string>();
  for (const skill of registry.skills) {
    if (names.has(skill.name))
      return yield* ProjectContextRegistryInvalidError.make({
        reason: `Duplicate project skill name: ${skill.name}.`,
      });
    names.add(skill.name);
    if (skill.snapshot.kind === "local" && skill.name !== skill.snapshot.skillName)
      return yield* ProjectContextRegistryInvalidError.make({
        reason: `Local project skill ${skill.name} differs from original name ${skill.snapshot.skillName}.`,
      });
  }
  return ProjectContextRegistrySchema.make({
    version: 2,
    skills: registry.skills.toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
  });
});
const json = Schema.fromJsonString(ProjectContextRegistrySchema, { space: 2 });
export const decodeProjectContextRegistry = (input: string) =>
  Schema.decodeEffect(json, { onExcessProperty: "error" })(input).pipe(
    Effect.mapError((error) =>
      ProjectContextRegistryInvalidError.make({
        reason: `${error.message} ${contextRecreationGuidance}`,
      }),
    ),
    Effect.flatMap(validate),
  );
export const encodeProjectContextRegistry = (registry: ProjectContextRegistry) =>
  validate(registry).pipe(
    Effect.flatMap((value) => Schema.encodeEffect(json)(value)),
    Effect.map((value) => `${value}\n`),
    Effect.mapError((error) =>
      error._tag === "ProjectContextRegistryInvalidError"
        ? error
        : ProjectContextRegistryInvalidError.make({ reason: error.message }),
    ),
  );
