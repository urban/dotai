import { Equal, Schema } from "effect";
import { dual } from "effect/Function";
import { RelativeToolboxPathSchema, ToolboxDigestSchema } from "../toolbox/Toolbox";
import { VerifiedCommitSchema } from "../source/Source";
export { VerifiedCommitSchema } from "../source/Source";

export const SkillNameSchema = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
);
export const DescriptionSchema = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(1024),
);
export const CanonicalPathSchema = Schema.String.check(
  Schema.isPattern(/^\//u),
  Schema.makeFilter((value) => !value.includes("\0"), { expected: "a path without NUL bytes" }),
);
export const SourcePathSchema = Schema.Union([Schema.Literal("."), RelativeToolboxPathSchema]);
const UuidSchema = Schema.String.check(Schema.isUUID());
const GitUrlSchema = Schema.String.check(Schema.isMinLength(1));
export const RequestedRefSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("default") }),
  Schema.Struct({
    kind: Schema.Literal("named"),
    value: Schema.String.check(Schema.isMinLength(1)),
  }),
  Schema.Struct({ kind: Schema.Literal("commit"), value: VerifiedCommitSchema }),
]);
export const LocalOriginSchema = Schema.Struct({
  kind: Schema.Literal("local"),
  path: CanonicalPathSchema,
  skillPath: SourcePathSchema,
  skillName: SkillNameSchema,
});
export const GitOriginSchema = Schema.Struct({
  kind: Schema.Literal("git"),
  url: GitUrlSchema,
  requestedRef: RequestedRefSchema,
  namespacePath: SourcePathSchema,
  skillPath: SourcePathSchema,
  skillName: SkillNameSchema,
});
export const OriginSchema = Schema.Union([LocalOriginSchema, GitOriginSchema]);
export type SkillOrigin = typeof OriginSchema.Type;
export const RegistrationSchema = Schema.Union([
  Schema.Struct({
    ...LocalOriginSchema.fields,
    registrationId: UuidSchema,
    observedDigest: ToolboxDigestSchema,
  }),
  Schema.Struct({
    ...GitOriginSchema.fields,
    registrationId: UuidSchema,
    commit: VerifiedCommitSchema,
    sourceDigest: ToolboxDigestSchema,
    digest: ToolboxDigestSchema,
  }),
]);
export type Registration = typeof RegistrationSchema.Type;
export const SnapshotSchema = Schema.Union([
  Schema.Struct({ ...LocalOriginSchema.fields, digest: ToolboxDigestSchema }),
  Schema.Struct({
    ...GitOriginSchema.fields,
    commit: VerifiedCommitSchema,
    sourceDigest: ToolboxDigestSchema,
    digest: ToolboxDigestSchema,
  }),
]);
export type SkillSnapshot = typeof SnapshotSchema.Type;
export const CentralStateSchema = Schema.Struct({
  version: Schema.Literal(1),
  registryId: UuidSchema,
  generation: UuidSchema,
  entries: Schema.Record(SkillNameSchema, RegistrationSchema),
  targets: Schema.Record(
    UuidSchema,
    Schema.Struct({
      path: CanonicalPathSchema,
      skills: Schema.Record(
        SkillNameSchema,
        Schema.Struct({ mode: Schema.Literals(["link", "copy"]), registrationId: UuidSchema }),
      ),
    }),
  ),
});
export type CentralState = typeof CentralStateSchema.Type;

export const originOf = (source: SkillOrigin): SkillOrigin =>
  source.kind === "local"
    ? LocalOriginSchema.make({
        kind: "local",
        path: source.path,
        skillPath: source.skillPath,
        skillName: source.skillName,
      })
    : GitOriginSchema.make({
        kind: "git",
        url: source.url,
        requestedRef: source.requestedRef,
        namespacePath: source.namespacePath,
        skillPath: source.skillPath,
        skillName: source.skillName,
      });
export const sameOrigin: {
  (right: SkillOrigin): (left: SkillOrigin) => boolean;
  (left: SkillOrigin, right: SkillOrigin): boolean;
} = dual(2, (left: SkillOrigin, right: SkillOrigin): boolean =>
  Equal.equals(originOf(left), originOf(right)),
);

export const snapshotOf: {
  (digest: typeof ToolboxDigestSchema.Type): (registration: Registration) => SkillSnapshot;
  (registration: Registration, digest: typeof ToolboxDigestSchema.Type): SkillSnapshot;
} = dual(2, (registration: Registration, digest: typeof ToolboxDigestSchema.Type): SkillSnapshot =>
  registration.kind === "local"
    ? SnapshotSchema.make({
        ...originOf(registration),
        kind: "local",
        path: registration.path,
        digest,
      })
    : SnapshotSchema.make({
        ...originOf(registration),
        kind: "git",
        url: registration.url,
        requestedRef: registration.requestedRef,
        namespacePath: registration.namespacePath,
        commit: registration.commit,
        sourceDigest: registration.sourceDigest,
        digest,
      }),
);
