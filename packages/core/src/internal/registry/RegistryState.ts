import { Schema } from "effect";
import { dual } from "effect/Function";
import { ToolboxDigestSchema } from "../toolbox/Toolbox";
import { VerifiedCommitSchema } from "../source/Source";
import {
  LocalOriginSchema,
  GitOriginSchema,
  SkillNameSchema,
  CanonicalPathSchema,
  SnapshotSchema,
  originOf,
} from "../source/SkillSnapshot";
export { VerifiedCommitSchema } from "../source/Source";
export {
  SkillNameSchema,
  DescriptionSchema,
  CanonicalPathSchema,
  SourcePathSchema,
  RequestedRefSchema,
  LocalOriginSchema,
  GitOriginSchema,
  OriginSchema,
  SnapshotSchema,
  originOf,
  sameOrigin,
} from "../source/SkillSnapshot";
export type SkillOrigin = import("../source/SkillSnapshot").SkillOrigin;
export type SkillSnapshot = import("../source/SkillSnapshot").SkillSnapshot;
const UuidSchema = Schema.String.check(Schema.isUUID());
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
