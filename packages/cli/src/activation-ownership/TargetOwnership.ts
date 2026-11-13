import { Context, Effect, FileSystem, Layer, Option, Path, Schema } from "effect";
import { PathEvidence } from "../filesystem/PathEvidence";
import { SkillNameSchema, SnapshotSchema } from "../registry/RegistryState";
import { sameDigest, Toolbox } from "../toolbox/Toolbox";

export class TargetOwnershipError extends Schema.TaggedError<TargetOwnershipError>()(
  "TargetOwnershipError",
  { path: Schema.String, reason: Schema.String },
) {}

const UuidSchema = Schema.String.check(Schema.isUUID());
export const ActivationSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("link"),
    registryId: UuidSchema,
    registrationId: UuidSchema,
  }),
  Schema.Struct({ kind: Schema.Literal("copy"), snapshot: SnapshotSchema }),
]);
export const TargetManifestSchema = Schema.Struct({
  version: Schema.Literal(2),
  targetId: UuidSchema,
  skills: Schema.Record(SkillNameSchema, ActivationSchema),
});
export type TargetManifest = typeof TargetManifestSchema.Type;
export interface KnownLink {
  readonly targetId: string;
  readonly targetPath: string;
  readonly name: string;
  readonly registryId: string;
  readonly registrationId: string;
  readonly reference: string;
}

// This evidence owner never mutates targets. Central usage locates a target;
// its own strict manifest and actual paths establish whether a link remains.
export class TargetOwnership extends Context.Service<
  TargetOwnership,
  {
    readonly verifyKnownLink: (
      input: KnownLink,
    ) => Effect.Effect<"active" | "removed", TargetOwnershipError>;
  }
>()("@urban/dotai/activation-ownership/TargetOwnership") {
  static readonly layer = Layer.effect(
    TargetOwnership,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const evidence = yield* PathEvidence;
      const toolbox = yield* Toolbox;
      const verifyKnownLink = (input: KnownLink) =>
        Effect.gen(function* () {
          if ((yield* fs.realPath(input.targetPath)) !== input.targetPath)
            return yield* TargetOwnershipError.make({
              path: input.targetPath,
              reason:
                "Known target canonical location changed; reconcile its identity before proceeding.",
            });
          const candidates = [
            {
              manifest: path.join(input.targetPath, "dotai-lock.json"),
              skills: path.join(input.targetPath, ".agents", "skills"),
            },
            {
              manifest: path.join(input.targetPath, ".agents", ".dotai-lock.json"),
              skills: path.join(input.targetPath, ".agents", "skills"),
            },
          ];
          const matching: Array<{ readonly manifest: TargetManifest; readonly skills: string }> =
            [];
          for (const candidate of candidates) {
            const info = yield* evidence.optional(candidate.manifest);
            if (Option.isNone(info)) continue;
            if (!info.value.isFile())
              return yield* TargetOwnershipError.make({
                path: candidate.manifest,
                reason: "Target manifest must be a regular file.",
              });
            const manifest = yield* Schema.decodeEffect(
              Schema.fromJsonString(TargetManifestSchema),
              { onExcessProperty: "error" },
            )(yield* fs.readFileString(candidate.manifest)).pipe(
              Effect.mapError((error) =>
                TargetOwnershipError.make({
                  path: candidate.manifest,
                  reason: `Invalid/unsupported activation ownership. Preserve it and reconcile manually: ${error.message}`,
                }),
              ),
            );
            if (manifest.targetId === input.targetId)
              matching.push({ manifest, skills: candidate.skills });
          }
          const owned = matching[0];
          if (matching.length !== 1 || owned === undefined)
            return yield* TargetOwnershipError.make({
              path: input.targetPath,
              reason: "Known target identity is missing or ambiguous; its link usage is uncertain.",
            });
          for (const directory of [path.dirname(owned.skills), owned.skills]) {
            const actual = yield* evidence.optional(directory);
            if (
              Option.isSome(actual) &&
              (!actual.value.isDirectory() || (yield* fs.realPath(directory)) !== directory)
            )
              return yield* TargetOwnershipError.make({
                path: directory,
                reason: "Target skill storage is replaced or traverses an unexpected link.",
              });
          }
          const destination = path.join(owned.skills, input.name);
          const entry = owned.manifest.skills[input.name];
          const actual = yield* evidence.optional(destination);
          if (entry === undefined) {
            if (Option.isSome(actual))
              return yield* TargetOwnershipError.make({
                path: destination,
                reason: "Unrecorded target path remains; link usage is uncertain.",
              });
            return "removed";
          }
          if (entry.kind === "copy") {
            if (
              Option.isNone(actual) ||
              !actual.value.isDirectory() ||
              !sameDigest(yield* toolbox.digest(destination), entry.snapshot.digest)
            )
              return yield* TargetOwnershipError.make({
                path: destination,
                reason:
                  "Target copy evidence is inconsistent; reconcile stale link usage before proceeding.",
              });
            return "removed";
          }
          if (
            entry.registryId !== input.registryId ||
            entry.registrationId !== input.registrationId ||
            Option.isNone(actual) ||
            !actual.value.isSymbolicLink() ||
            (yield* evidence.linkText(destination)) !== input.reference
          )
            return yield* TargetOwnershipError.make({
              path: destination,
              reason: "Known target link/ownership differs or is missing; usage is uncertain.",
            });
          return "active";
        }).pipe(
          Effect.mapError((error) =>
            error._tag === "TargetOwnershipError"
              ? error
              : TargetOwnershipError.make({
                  path: input.targetPath,
                  reason: `Known target is unreadable or inconsistent; link usage is uncertain. ${String(error)}`,
                }),
          ),
        );
      return TargetOwnership.of({ verifyKnownLink });
    }),
  );
}
