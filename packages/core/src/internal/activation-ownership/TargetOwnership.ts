import {
  Record as Records,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Schema,
} from "effect";
import { PathEvidence } from "../filesystem/PathEvidence.js";
import {
  RegistryIdSchema,
  RegistrationIdSchema,
  TargetIdSchema,
  SkillNameSchema,
  SnapshotSchema,
} from "../registry/RegistryState.js";
import { sameDigest, Toolbox } from "../toolbox/Toolbox.js";

export class TargetOwnershipError extends Schema.TaggedError<
  TargetOwnershipError,
  { readonly brand: unique symbol }
>()("TargetOwnershipError", {
  path: Schema.String,
  reason: Schema.String,
  issue: Schema.optionalKey(Schema.Literals(["replaced", "edited", "changed"])),
}) {
  override get message(): string {
    return `${this.path}: ${this.reason}`;
  }
}

export const ActivationSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("link"),
    registryId: RegistryIdSchema,
    registrationId: RegistrationIdSchema,
  }),
  Schema.Struct({ kind: Schema.Literal("copy"), snapshot: SnapshotSchema }),
]);
export const TargetManifestSchema = Schema.Struct({
  version: Schema.Literal(2),
  targetId: TargetIdSchema,
  skills: Schema.Record(SkillNameSchema, ActivationSchema),
});
export type TargetManifest = typeof TargetManifestSchema.Type;
export type Activation = typeof ActivationSchema.Type;
type CanonicalPath = import("../source/SkillSnapshot.js").CanonicalPath;
type SkillName = typeof SkillNameSchema.Type;
export interface TargetLocation {
  readonly kind: "local" | "global";
  readonly rootPath: CanonicalPath;
  readonly skillsPath: string;
  readonly manifestPath: string;
}
export type OwnedPath =
  | { readonly kind: "missing" }
  | {
      readonly kind: "link";
      readonly identity: import("../filesystem/PathEvidence.js").PathIdentity;
      readonly target: string;
    }
  | {
      readonly kind: "copy";
      readonly identity: import("../filesystem/PathEvidence.js").PathIdentity;
      readonly digest: import("../toolbox/Toolbox.js").ToolboxDigest;
    };
export interface KnownLink {
  readonly targetId: typeof TargetIdSchema.Type;
  readonly targetPath: CanonicalPath;
  readonly name: SkillName;
  readonly registryId: typeof RegistryIdSchema.Type;
  readonly registrationId: typeof RegistrationIdSchema.Type;
  readonly reference: string;
}

// This evidence owner never mutates targets. Central usage locates a target;
// its own strict manifest and actual paths establish whether a link remains.
export class TargetOwnership extends Context.Service<
  TargetOwnership,
  {
    readonly locations: (rootPath: CanonicalPath, kind: "local" | "global") => TargetLocation;
    readonly read: (
      target: TargetLocation,
    ) => Effect.Effect<Option.Option<TargetManifest>, TargetOwnershipError>;
    readonly inspect: (
      target: TargetLocation,
      name: SkillName,
      activation: Activation,
    ) => Effect.Effect<OwnedPath, TargetOwnershipError>;
    readonly resolveKnown: (input: {
      readonly targetId: typeof TargetIdSchema.Type;
      readonly targetPath: CanonicalPath;
    }) => Effect.Effect<
      { readonly target: TargetLocation; readonly manifest: TargetManifest },
      TargetOwnershipError
    >;
    readonly verifyKnownLink: (
      input: KnownLink,
    ) => Effect.Effect<"active" | "removed", TargetOwnershipError>;
  }
>()("@urban/dotai-core/internal/activation-ownership/TargetOwnership") {
  static readonly layer = Layer.effect(
    TargetOwnership,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const evidence = yield* PathEvidence;
      const toolbox = yield* Toolbox;
      const locations = (rootPath: CanonicalPath, kind: "local" | "global"): TargetLocation => ({
        kind,
        rootPath,
        skillsPath: path.join(rootPath, ".agents", "skills"),
        manifestPath:
          kind === "local"
            ? path.join(rootPath, "dotai-lock.json")
            : path.join(rootPath, ".agents", ".dotai-lock.json"),
      });
      const read = (target: TargetLocation) =>
        Effect.gen(function* () {
          if (
            (yield* fs.realPath(target.rootPath)) !== target.rootPath ||
            (yield* fs.stat(target.rootPath)).type !== "Directory"
          ) {
            return yield* TargetOwnershipError.make({
              path: target.rootPath,
              reason: "Target must be an existing canonical directory.",
            });
          }
          for (const directory of [path.dirname(target.skillsPath), target.skillsPath]) {
            const actual = yield* evidence.optional(directory);
            if (
              Option.isSome(actual) &&
              (!actual.value.isDirectory() || (yield* fs.realPath(directory)) !== directory)
            ) {
              return yield* TargetOwnershipError.make({
                path: directory,
                reason: "Target skill storage is replaced or traverses an unexpected link.",
              });
            }
          }
          const actual = yield* evidence.optional(target.manifestPath);
          if (Option.isNone(actual)) {
            return Option.none<TargetManifest>();
          }
          if (!actual.value.isFile()) {
            return yield* TargetOwnershipError.make({
              path: target.manifestPath,
              reason: "Target manifest must be a regular file.",
            });
          }
          const manifest = yield* Schema.decodeEffect(Schema.fromJsonString(TargetManifestSchema), {
            onExcessProperty: "error",
          })(yield* fs.readFileString(target.manifestPath)).pipe(
            Effect.mapError(() =>
              TargetOwnershipError.make({
                path: target.manifestPath,
                reason:
                  "Dotai cannot verify who owns these activations. Preserve edits and backups, then manually recreate this target's ordinary activations. No old-format conversion is supported.",
              }),
            ),
          );
          return Option.some(manifest);
        }).pipe(
          Effect.mapError((error) =>
            error._tag === "TargetOwnershipError"
              ? error
              : TargetOwnershipError.make({ path: target.manifestPath, reason: String(error) }),
          ),
        );
      const inspect = (target: TargetLocation, name: SkillName, activation: Activation) =>
        Effect.gen(function* (): Effect.fn.Return<
          OwnedPath,
          | import("effect/PlatformError").PlatformError
          | import("../filesystem/PathEvidence.js").PathEvidenceError
          | import("../toolbox/Toolbox.js").ToolboxError
          | TargetOwnershipError
        > {
          const location = path.join(target.skillsPath, name);
          const actual = yield* evidence.optional(location);
          if (Option.isNone(actual)) {
            return { kind: "missing" };
          }
          if (activation.kind === "link") {
            if (!actual.value.isSymbolicLink()) {
              return yield* TargetOwnershipError.make({
                path: location,
                reason: "Owned link was replaced by a different path kind.",
                issue: "replaced",
              });
            }
            return {
              kind: "link",
              identity: actual.value,
              target: yield* evidence.linkText(location),
            };
          }
          if (!actual.value.isDirectory() || (yield* fs.realPath(location)) !== location) {
            return yield* TargetOwnershipError.make({
              path: location,
              reason: "Owned copy was replaced or traverses a link.",
              issue: "replaced",
            });
          }
          return { kind: "copy", identity: actual.value, digest: yield* toolbox.digest(location) };
        }).pipe(
          Effect.mapError((error) =>
            error._tag === "TargetOwnershipError"
              ? error
              : TargetOwnershipError.make({
                  path: path.join(target.skillsPath, name),
                  reason: String(error),
                }),
          ),
        );
      const resolveKnown = (input: {
        readonly targetId: typeof TargetIdSchema.Type;
        readonly targetPath: CanonicalPath;
      }) =>
        Effect.gen(function* () {
          if ((yield* fs.realPath(input.targetPath)) !== input.targetPath) {
            return yield* TargetOwnershipError.make({
              path: input.targetPath,
              reason:
                "Known target canonical location changed; reconcile its identity before proceeding.",
            });
          }
          const matching: Array<{
            readonly manifest: TargetManifest;
            readonly target: TargetLocation;
          }> = [];
          for (const kind of ["local", "global"] satisfies ReadonlyArray<"local" | "global">) {
            const target = locations(input.targetPath, kind);
            const manifest = yield* read(target);
            if (Option.isSome(manifest) && manifest.value.targetId === input.targetId) {
              matching.push({ manifest: manifest.value, target });
            }
          }
          const owned = matching[0];
          if (matching.length !== 1 || owned === undefined) {
            return yield* TargetOwnershipError.make({
              path: input.targetPath,
              reason: "Known target identity is missing or ambiguous; its usage is uncertain.",
            });
          }
          return owned;
        }).pipe(
          Effect.mapError((error) =>
            error._tag === "TargetOwnershipError"
              ? error
              : TargetOwnershipError.make({ path: input.targetPath, reason: String(error) }),
          ),
        );
      const verifyKnownLink = (input: KnownLink) =>
        Effect.gen(function* () {
          const owned = yield* resolveKnown(input);
          const destination = path.join(owned.target.skillsPath, input.name);
          const entry = Option.getOrUndefined(Records.get(owned.manifest.skills, input.name));
          const actual = yield* evidence.optional(destination);
          if (entry === undefined) {
            if (Option.isSome(actual)) {
              return yield* TargetOwnershipError.make({
                path: destination,
                reason: "Unrecorded target path remains; link usage is uncertain.",
              });
            }
            return "removed";
          }
          if (entry.kind === "copy") {
            if (
              Option.isNone(actual) ||
              !actual.value.isDirectory() ||
              !sameDigest(yield* toolbox.digest(destination), entry.snapshot.digest)
            ) {
              return yield* TargetOwnershipError.make({
                path: destination,
                reason:
                  "Target copy evidence is inconsistent; reconcile stale link usage before proceeding.",
              });
            }
            return "removed";
          }
          if (
            entry.registryId !== input.registryId ||
            entry.registrationId !== input.registrationId ||
            Option.isNone(actual) ||
            !actual.value.isSymbolicLink() ||
            (yield* evidence.linkText(destination)) !== input.reference
          ) {
            return yield* TargetOwnershipError.make({
              path: destination,
              reason: "Known target link/ownership differs or is missing; usage is uncertain.",
            });
          }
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
      return TargetOwnership.of({ locations, read, inspect, resolveKnown, verifyKnownLink });
    }),
  );
}
