import * as Records from "effect/Record";
import { Context, Effect, Equal, FileSystem, Layer, Option, Path, Schema } from "effect";
import {
  TargetOwnership,
  TargetOwnershipError,
  TargetManifestSchema,
} from "../activation-ownership/TargetOwnership";
import { PathEvidence } from "../filesystem/PathEvidence";
import { SafeWrites } from "../filesystem/SafeWrites";
import { Registry } from "../registry/Registry";
import { RegistryInputError } from "../registry/RegistryError";
import { RegistryStore } from "../registry/RegistryStore";
import { RuntimeDirectories } from "../runtime/RuntimeDirectories";

type TargetLocation = import("../activation-ownership/TargetOwnership").TargetLocation;
type TargetManifest = import("../activation-ownership/TargetOwnership").TargetManifest;
type CentralState = import("../registry/RegistryState").CentralState;
export interface ActivationTargetInput {
  readonly global?: boolean;
  readonly target?: string;
}

const makeActivationTarget = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runtime = yield* RuntimeDirectories;
  const ownership = yield* TargetOwnership;
  const evidence = yield* PathEvidence;
  const registry = yield* Registry;
  const store = yield* RegistryStore;
  const writes = yield* SafeWrites;
  const resolve = Effect.fnUntraced(function* (input: ActivationTargetInput) {
    if (input.global === true && input.target !== undefined)
      return yield* RegistryInputError.make({
        reason: "--target and --global are mutually exclusive.",
      });
    const directories = yield* runtime.getDirectories;
    const requested =
      input.global === true
        ? directories.homeDirectory
        : path.resolve(directories.currentWorkingDirectory, input.target ?? ".");
    const root = yield* fs.realPath(requested).pipe(
      Effect.mapError((error) =>
        TargetOwnershipError.make({
          path: requested,
          reason: `Target project must exist and be readable. ${String(error)}`,
        }),
      ),
    );
    if ((yield* fs.stat(root)).type !== "Directory")
      return yield* TargetOwnershipError.make({
        path: root,
        reason: "Target project must be an existing directory.",
      });
    return ownership.locations(root, input.global === true ? "global" : "local");
  });
  const checkIdentity = Effect.fnUntraced(function* (
    target: TargetLocation,
    manifest: Option.Option<TargetManifest>,
    state: Option.Option<CentralState>,
  ) {
    if (Option.isNone(manifest)) {
      if (
        Option.isSome(state) &&
        Object.values(state.value.targets).some((entry) => entry.path === target.rootPath)
      )
        return yield* TargetOwnershipError.make({
          path: target.manifestPath,
          reason:
            "Central target usage exists but its ownership manifest is missing. Preserve paths and reconcile only this target before retrying.",
        });
      return false;
    }
    const owned = manifest.value;
    const current = Option.getOrUndefined(state);
    const recorded = current?.targets[owned.targetId];
    if (
      current !== undefined &&
      Object.entries(current.targets).some(
        ([id, entry]) => id !== owned.targetId && entry.path === target.rootPath,
      )
    )
      return yield* TargetOwnershipError.make({
        path: target.rootPath,
        reason:
          "This location is recorded under a different target identity. Preserve both records and reconcile manually.",
      });
    const moved = recorded !== undefined && recorded.path !== target.rootPath;
    if (moved && Option.isSome(yield* evidence.optional(recorded.path)))
      return yield* TargetOwnershipError.make({
        path: target.rootPath,
        reason: `Duplicate target ID at two extant locations: ${recorded.path} and ${target.rootPath}. Do not copy activation manifests between projects; reconcile the duplicate manually.`,
      });
    for (const [name, entry] of Object.entries(owned.skills)) {
      const usage =
        recorded === undefined
          ? undefined
          : Option.getOrUndefined(Records.get(recorded.skills, name));
      if (entry.kind === "link") {
        const registration =
          current === undefined
            ? undefined
            : Option.getOrUndefined(Records.get(current.entries, name));
        if (
          current === undefined ||
          registration === undefined ||
          entry.registryId !== current.registryId ||
          entry.registrationId !== registration.registrationId ||
          usage?.mode !== "link" ||
          usage.registrationId !== entry.registrationId
        )
          return yield* TargetOwnershipError.make({
            path: target.manifestPath,
            reason: `Link ${name} has missing or mismatched registry/target usage ownership; reconcile before retrying.`,
          });
        if (moved) {
          const reference = yield* registry.ownedReference(name, registration);
          if (
            (yield* ownership.verifyKnownLink({
              targetId: owned.targetId,
              targetPath: target.rootPath,
              name,
              registryId: current.registryId,
              registrationId: entry.registrationId,
              reference: reference.reference,
            })) !== "active"
          )
            return yield* TargetOwnershipError.make({
              path: target.rootPath,
              reason: `Moved target does not prove its recorded ${name} link.`,
            });
        }
      } else if (usage !== undefined && usage.mode !== "copy")
        return yield* TargetOwnershipError.make({
          path: target.manifestPath,
          reason: `Copy ${name} disagrees with central usage mode.`,
        });
    }
    if (recorded !== undefined)
      for (const name of Object.keys(recorded.skills))
        if (!Records.has(owned.skills, name))
          return yield* TargetOwnershipError.make({
            path: target.manifestPath,
            reason: `Central usage ${name} is absent from target ownership. Reconcile that target's records before retrying.`,
          });
    return moved;
  });
  const verify = Effect.fnUntraced(function* (target: TargetLocation, manifest: TargetManifest) {
    const observed = yield* ownership.read(target);
    if (Option.isNone(observed) || !Equal.equals(observed.value, manifest))
      return yield* TargetOwnershipError.make({
        path: target.manifestPath,
        reason:
          "Target ownership changed or could not be verified. Preserve current paths and retained material; inspect matching central usage before retrying.",
      });
  });
  const save = Effect.fnUntraced(function* (target: TargetLocation, manifest: TargetManifest) {
    const sorted = TargetManifestSchema.make({
      ...manifest,
      skills: Object.fromEntries(
        Object.entries(manifest.skills).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      ),
    });
    const json = yield* Schema.encodeEffect(Schema.fromJsonString(TargetManifestSchema))(sorted);
    yield* writes.replaceFile(target.manifestPath, `${json}\n`);
    yield* verify(target, sorted);
    return sorted;
  });
  const verifySaved = Effect.fnUntraced(function* (
    target: TargetLocation,
    manifest: TargetManifest,
    state: Option.Option<CentralState>,
  ) {
    yield* verify(target, manifest);
    const current = yield* store.read;
    if (!Equal.equals(current, state))
      return yield* TargetOwnershipError.make({
        path: (yield* store.locations).state,
        reason:
          "Central usage changed or could not be verified after target publication. Preserve retained content and reconcile only affected ownership before retrying.",
      });
    yield* checkIdentity(target, Option.some(manifest), current);
  });
  return { resolve, checkIdentity, save, verifySaved };
});

export class ActivationTarget extends Context.Service<
  ActivationTarget,
  Effect.Success<typeof makeActivationTarget>
>()("@urban/dotai/skills/ActivationTarget") {
  static readonly layer = Layer.effect(ActivationTarget, makeActivationTarget);
}
