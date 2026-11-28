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
  sameOrigin,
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
const LocalRegistrationV1Schema = Schema.Struct({
  ...LocalOriginSchema.fields,
  registrationId: UuidSchema,
  observedDigest: ToolboxDigestSchema,
});
const GitRegistrationSchema = Schema.Struct({
  ...GitOriginSchema.fields,
  registrationId: UuidSchema,
  commit: VerifiedCommitSchema,
  sourceDigest: ToolboxDigestSchema,
  digest: ToolboxDigestSchema,
});
const LegacyRegistrationSchema = Schema.Union([LocalRegistrationV1Schema, GitRegistrationSchema]);
export const RegistrationSchema = Schema.Union([
  Schema.Struct({
    ...LocalRegistrationV1Schema.fields,
    previousOrigins: Schema.Array(LocalOriginSchema),
  }),
  GitRegistrationSchema,
]);
export type Registration = typeof RegistrationSchema.Type;
export const CentralStateSchema = Schema.Struct({
  version: Schema.Literal(2),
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
export const StoredCentralStateSchema = Schema.Union([
  CentralStateSchema,
  Schema.Struct({
    ...CentralStateSchema.fields,
    version: Schema.Literal(1),
    entries: Schema.Record(SkillNameSchema, LegacyRegistrationSchema),
  }),
]);
export type CentralState = typeof CentralStateSchema.Type;

// Only this registry owner interprets relocation continuity. Snapshots keep their
// original capture provenance; neither names nor content imply continuity.
export const registrationOrigins = (registration: Registration): ReadonlyArray<SkillOrigin> =>
  registration.kind === "local"
    ? [originOf(registration), ...registration.previousOrigins]
    : [originOf(registration)];
export const matchesRegistrationOrigin: {
  (origin: SkillOrigin): (registration: Registration) => boolean;
  (registration: Registration, origin: SkillOrigin): boolean;
} = dual(2, (registration: Registration, origin: SkillOrigin): boolean =>
  registrationOrigins(registration).some((candidate) => sameOrigin(candidate, origin)),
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
