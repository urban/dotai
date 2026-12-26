import { activationFailure } from "./ActivationFailure.js";
import { SecureRandom } from "effect/crypto";
import { BatchProgress } from "../../CoreConfig.js";
import {
  Record as Records,
  Context,
  Effect,
  Equal,
  FileSystem,
  Layer,
  Option,
  Path,
  Schema,
} from "effect";
import { TargetOwnership, TargetOwnershipError } from "../activation-ownership/TargetOwnership.js";
import { PathEvidence } from "../filesystem/PathEvidence.js";
import { SafeWrites } from "../filesystem/SafeWrites.js";
import { Registry } from "../registry/Registry.js";
import { manualRecovery, RegistryError, RegistryInputError } from "../registry/RegistryError.js";
import { sameOrigin, SkillNameSchema } from "../registry/RegistryState.js";
import { RegistryStore } from "../registry/RegistryStore.js";
import { sameDigest, Toolbox } from "../toolbox/Toolbox.js";
import { ActivationTarget } from "./ActivationTarget.js";
import { SkillRemovalError } from "./SkillRemovalError.js";

type SkillName = typeof SkillNameSchema.Type;
type ActivationTargetInput = import("./ActivationTarget.js").ActivationTargetInput;
type Activation = import("../activation-ownership/TargetOwnership.js").Activation;
type OwnedPath = import("../activation-ownership/TargetOwnership.js").OwnedPath;
type TargetManifest = import("../activation-ownership/TargetOwnership.js").TargetManifest;
type RegisteredSkill = import("../registry/Registry.js").RegisteredSkill;
type PathIdentity = import("../filesystem/PathEvidence.js").PathIdentity;
type ToolboxDigest = import("../toolbox/Toolbox.js").ToolboxDigest;
type CopyActivation = Extract<Activation, { readonly kind: "copy" }>;
type LinkActivation = Extract<Activation, { readonly kind: "link" }>;
type CopyPath = Extract<OwnedPath, { readonly kind: "copy" | "missing" }>;
export interface ActivationMaintenanceInput extends ActivationTargetInput {
  readonly names: ReadonlyArray<string>;
}
export interface ActivationMaintenanceOutcome {
  readonly name: SkillName;
  readonly status: "refreshed" | "removed" | "unchanged" | "absent";
}
export interface ActivationMaintenanceRetained {
  readonly path: string;
  readonly reason: string;
}
type Prepared =
  | { readonly kind: "absent"; readonly name: SkillName }
  | {
      readonly kind: "remove-missing-link";
      readonly name: SkillName;
      readonly activation: LinkActivation;
      readonly observed: Extract<OwnedPath, { readonly kind: "missing" }>;
    }
  | {
      readonly kind: "remove-link";
      readonly name: SkillName;
      readonly activation: LinkActivation;
      readonly observed: Extract<OwnedPath, { readonly kind: "link" }>;
      readonly reference: string;
    }
  | {
      readonly kind: "remove-copy";
      readonly name: SkillName;
      readonly activation: CopyActivation;
      readonly observed: CopyPath;
    }
  | {
      readonly kind: "current-copy";
      readonly name: SkillName;
      readonly activation: CopyActivation;
      readonly observed: Extract<OwnedPath, { readonly kind: "copy" }>;
      readonly skill: RegisteredSkill;
    }
  | {
      readonly kind: "refresh-copy";
      readonly name: SkillName;
      readonly activation: CopyActivation;
      readonly observed: CopyPath;
      readonly skill: RegisteredSkill;
      readonly staged: string;
    };

const makeSkillActivationMaintenance = Effect.gen(function* () {
  const targets = yield* ActivationTarget;
  const ownership = yield* TargetOwnership;
  const store = yield* RegistryStore;
  const registry = yield* Registry;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const evidence = yield* PathEvidence;
  const secureRandom = yield* SecureRandom.SecureRandom;
  const toolbox = yield* Toolbox;
  const writes = yield* SafeWrites;

  const run = (
    action: "refresh" | "remove",
    input: ActivationMaintenanceInput,
    preparation?: { readonly manifest: TargetManifest; readonly validateOnly: boolean },
  ) =>
    Effect.gen(function* () {
      const target = yield* targets.resolve(input);
      const initialManifest = yield* ownership.read(target);
      if (
        preparation !== undefined &&
        !Equal.equals(initialManifest, Option.some(preparation.manifest))
      ) {
        return yield* TargetOwnershipError.make({
          path: target.manifestPath,
          reason: "Target ownership changed since bulk removal was planned; retry before removal.",
        });
      }
      const initialState = yield* store.read;
      const moved = yield* targets.checkIdentity(target, initialManifest, initialState);
      const locations = yield* store.locations;
      const prepared: Array<Prepared> = [];
      const completed: Array<ActivationMaintenanceOutcome> = [];
      const retained: Array<ActivationMaintenanceRetained> = [];
      const staging: Array<{
        readonly path: string;
        readonly identity: PathIdentity;
        readonly digest: ToolboxDigest;
      }> = [];
      let backups: Array<{
        readonly path: string;
        readonly identity: PathIdentity;
        readonly digest: ToolboxDigest;
      }> = [];
      let stagingParent: { readonly path: string; readonly identity: PathIdentity } | undefined;
      let failed = "preflight";
      let published = false;
      const perform = Effect.gen(function* () {
        const names = [...new Set(input.names)];
        // Bulk removal owns one row per project throughout both passes.
        const report =
          preparation === undefined ? yield* (yield* BatchProgress)(names) : () => Effect.void;
        for (const requested of names) {
          failed = requested;
          yield* report(requested, "Checking");
          const name = yield* Schema.decodeEffect(SkillNameSchema)(requested).pipe(
            Effect.mapError(() =>
              RegistryInputError.make({ reason: `Invalid target skill name ${requested}.` }),
            ),
          );
          const activation = Option.isSome(initialManifest)
            ? Option.getOrUndefined(Records.get(initialManifest.value.skills, name))
            : undefined;
          const destination = path.join(target.skillsPath, name);
          if (activation === undefined) {
            if (Option.isSome(yield* evidence.optional(destination))) {
              return yield* TargetOwnershipError.make({
                path: destination,
                reason:
                  "Unmanaged destination is not an owned activation; it will not be removed or refreshed.",
              });
            }
            if (action === "refresh") {
              return yield* RegistryInputError.make({
                reason: `Unknown owned copy ${name}. Run dotai skills list.`,
              });
            }
            prepared.push({ kind: "absent", name });
            yield* report(name, "Unchanged");
            continue;
          }
          const observed = yield* ownership.inspect(target, name, activation);
          if (activation.kind === "link") {
            if (action === "refresh") {
              return yield* RegistryInputError.make({
                reason: `${name} is a link. Use dotai registry update ${name} for shared content. Only copies can be refreshed.`,
              });
            }
            if (observed.kind === "missing") {
              prepared.push({ kind: "remove-missing-link", name, activation, observed });
              yield* report(name, "Queued");
              continue;
            }
            const registration = Option.isSome(initialState)
              ? Option.getOrUndefined(Records.get(initialState.value.entries, name))
              : undefined;
            if (registration === undefined || observed.kind !== "link") {
              return yield* TargetOwnershipError.make({
                path: destination,
                reason:
                  "Owned link is missing or lacks matching registry authority; reconcile its ownership before removal.",
              });
            }
            const owned = yield* registry.ownedReference(name, registration);
            if (observed.target !== owned.reference) {
              return yield* TargetOwnershipError.make({
                path: destination,
                reason:
                  "Owned link destination was replaced; preserve it and reconcile before removal.",
                issue: "replaced",
              });
            }
            prepared.push({
              kind: "remove-link",
              name,
              activation,
              observed,
              reference: owned.reference,
            });
            yield* report(name, "Queued");
            continue;
          }
          if (
            observed.kind === "link" ||
            (observed.kind === "copy" && !sameDigest(observed.digest, activation.snapshot.digest))
          ) {
            return yield* TargetOwnershipError.make({
              path: destination,
              reason:
                "This copy has local edits or was replaced. Back up your edits and restore the managed copy first.",
              issue: "edited",
            });
          }
          if (action === "remove") {
            prepared.push({ kind: "remove-copy", name, activation, observed });
            yield* report(name, "Queued");
            continue;
          }
          const skill = yield* registry.inspect(name);
          if (!(yield* registry.matchesSource(name, activation.snapshot))) {
            return yield* TargetOwnershipError.make({
              path: destination,
              reason:
                "Registered name now belongs to a different original source; refresh cannot retarget an owned snapshot.",
            });
          }
          if (
            observed.kind === "copy" &&
            sameDigest(activation.snapshot.digest, skill.snapshot.digest)
          ) {
            prepared.push({ kind: "current-copy", name, activation, observed, skill });
            yield* report(name, "Unchanged");
            continue;
          }
          if (stagingParent === undefined) {
            const directory = path.join(
              target.rootPath,
              ".agents",
              `.dotai-stage-${yield* secureRandom.uuidV4()}`,
            );
            yield* fs.makeDirectory(path.dirname(directory), { recursive: true });
            yield* fs.makeDirectory(directory, { mode: 0o700 });
            stagingParent = { path: directory, identity: yield* evidence.inspect(directory) };
          }
          yield* report(name, "Preparing");
          const captured = yield* registry.capture(name, stagingParent.path);
          if (!(yield* registry.matchesSource(name, activation.snapshot))) {
            return yield* TargetOwnershipError.make({
              path: destination,
              reason: "Source identity changed during capture; no refresh publication performed.",
            });
          }
          staging.push({
            path: captured.path,
            identity: yield* evidence.inspect(captured.path),
            digest: captured.digest,
          });
          prepared.push({
            kind: "refresh-copy",
            name,
            activation,
            observed,
            skill: captured.skill,
            staged: captured.path,
          });
          yield* report(name, "Queued");
        }
        if (prepared.length === 0) {
          return { target, reconciled: false, outcomes: completed, retained };
        }
        return yield* store.withWriter(
          Option.map(initialState, (state) => state.generation),
          (current, publish) =>
            Effect.gen(function* () {
              const currentManifest = yield* ownership.read(target);
              if (!Equal.equals(initialManifest, currentManifest)) {
                return yield* TargetOwnershipError.make({
                  path: target.manifestPath,
                  reason: "Target ownership changed during preparation; retry before publication.",
                });
              }
              yield* targets.checkIdentity(target, currentManifest, Option.some(current));
              // Revalidate the whole selected batch before changing its first live path.
              for (const entry of prepared) {
                const destination = path.join(target.skillsPath, entry.name);
                if (entry.kind === "absent") {
                  if (Option.isSome(yield* evidence.optional(destination))) {
                    return yield* TargetOwnershipError.make({
                      path: destination,
                      reason: "An unmanaged path appeared during preparation; preserved.",
                    });
                  }
                  continue;
                }
                const observed = yield* ownership.inspect(target, entry.name, entry.activation);
                if (entry.observed.kind === "missing") {
                  if (observed.kind !== "missing") {
                    return yield* TargetOwnershipError.make({
                      path: destination,
                      reason:
                        "Missing owned activation was replaced during preparation; preserved.",
                      issue: "changed",
                    });
                  }
                } else if (
                  observed.kind === "missing" ||
                  observed.kind !== entry.observed.kind ||
                  observed.identity.dev !== entry.observed.identity.dev ||
                  observed.identity.ino !== entry.observed.identity.ino
                ) {
                  return yield* TargetOwnershipError.make({
                    path: destination,
                    reason: "Owned path identity changed during preparation; preserved.",
                    issue: "changed",
                  });
                }
                if (entry.kind === "remove-missing-link") {
                  continue;
                }
                if (entry.kind === "remove-link") {
                  const registration = Option.getOrUndefined(
                    Records.get(current.entries, entry.name),
                  );
                  if (registration === undefined) {
                    return yield* TargetOwnershipError.make({
                      path: destination,
                      reason: "Matching registration disappeared before removal.",
                    });
                  }
                  const owned = yield* registry.ownedReference(entry.name, registration);
                  if (
                    observed.kind !== "link" ||
                    observed.target !== entry.reference ||
                    owned.reference !== entry.reference
                  ) {
                    return yield* TargetOwnershipError.make({
                      path: destination,
                      reason: "Owned link destination changed before removal.",
                      issue: "changed",
                    });
                  }
                } else {
                  if (
                    observed.kind === "copy" &&
                    !sameDigest(observed.digest, entry.activation.snapshot.digest)
                  ) {
                    return yield* TargetOwnershipError.make({
                      path: destination,
                      reason: "Owned copy bytes changed during preparation; preserved.",
                      issue: "edited",
                    });
                  }
                  if (entry.kind !== "remove-copy") {
                    const available = yield* registry.inspect(entry.name);
                    if (
                      available.registrationId !== entry.skill.registrationId ||
                      !sameOrigin(available.snapshot, entry.skill.snapshot) ||
                      !sameDigest(available.snapshot.digest, entry.skill.snapshot.digest)
                    ) {
                      return yield* TargetOwnershipError.make({
                        path: destination,
                        reason:
                          "Registered source changed during preparation; retry before refresh publication.",
                      });
                    }
                    if (
                      entry.kind === "refresh-copy" &&
                      !sameDigest(yield* toolbox.digest(entry.staged), entry.skill.snapshot.digest)
                    ) {
                      return yield* TargetOwnershipError.make({
                        path: entry.staged,
                        reason: "Prepared snapshot changed before publication.",
                      });
                    }
                  }
                }
              }
              if (preparation?.validateOnly === true) {
                return { target, reconciled: false, outcomes: completed, retained };
              }
              let state = current;
              let authority = initialState;
              let manifest: TargetManifest | undefined = Option.getOrUndefined(currentManifest);
              let changed = false;
              for (const entry of prepared) {
                failed = entry.name;
                if (entry.kind === "absent" || entry.kind === "current-copy") {
                  completed.push({
                    name: entry.name,
                    status: entry.kind === "absent" ? "absent" : "unchanged",
                  });
                  continue;
                }
                yield* report(entry.name, "Applying");
                if (manifest === undefined) {
                  return yield* TargetOwnershipError.make({
                    path: target.manifestPath,
                    reason: "Owned activation manifest is unavailable.",
                  });
                }
                const destination = path.join(target.skillsPath, entry.name);
                const previous = manifest;
                let priorCopy: Extract<OwnedPath, { readonly kind: "copy" }> | undefined;
                published = true;
                if (entry.kind === "remove-link") {
                  const actual = yield* ownership.inspect(target, entry.name, entry.activation);
                  if (
                    actual.kind !== "link" ||
                    actual.target !== entry.reference ||
                    actual.identity.ino !== entry.observed.identity.ino ||
                    actual.identity.dev !== entry.observed.identity.dev
                  ) {
                    return yield* TargetOwnershipError.make({
                      path: destination,
                      reason: "Owned link changed immediately before unlink; preserved.",
                      issue: "changed",
                    });
                  }
                } else if (entry.kind !== "remove-missing-link" && entry.observed.kind === "copy") {
                  const actual = yield* ownership.inspect(target, entry.name, entry.activation);
                  if (
                    actual.kind !== "copy" ||
                    actual.identity.ino !== entry.observed.identity.ino ||
                    actual.identity.dev !== entry.observed.identity.dev ||
                    !sameDigest(actual.digest, entry.activation.snapshot.digest)
                  ) {
                    return yield* TargetOwnershipError.make({
                      path: destination,
                      reason: "Owned copy changed immediately before retention; preserved.",
                      issue: "changed",
                    });
                  }
                  priorCopy = actual;
                } else if (Option.isSome(yield* evidence.optional(destination))) {
                  return yield* TargetOwnershipError.make({
                    path: destination,
                    reason:
                      "Missing activation destination appeared before publication; preserved.",
                    issue: "changed",
                  });
                }
                yield* publish((save) =>
                  Effect.gen(function* () {
                    let backup: (typeof backups)[number] | undefined;
                    if (entry.kind === "remove-link") {
                      yield* fs.remove(destination);
                    } else if (priorCopy !== undefined) {
                      const retainedPath = yield* writes.retain(destination);
                      backup = {
                        path: retainedPath,
                        identity: priorCopy.identity,
                        digest: priorCopy.digest,
                      };
                      backups.push(backup);
                    }
                    const nextSkills = { ...previous.skills };
                    if (entry.kind === "refresh-copy") {
                      yield* fs.makeDirectory(target.skillsPath, { recursive: true });
                      yield* fs.rename(entry.staged, destination);
                      nextSkills[entry.name] = { kind: "copy", snapshot: entry.skill.snapshot };
                    } else {
                      delete nextSkills[entry.name];
                    }
                    manifest = yield* targets.save(target, { ...previous, skills: nextSkills });
                    const recorded = state.targets[manifest.targetId];
                    if (entry.kind === "refresh-copy") {
                      state = yield* save({
                        ...state,
                        targets: {
                          ...state.targets,
                          [manifest.targetId]: {
                            path: target.rootPath,
                            skills: {
                              ...recorded?.skills,
                              [entry.name]: {
                                mode: "copy",
                                registrationId: entry.skill.registrationId,
                              },
                            },
                          },
                        },
                      });
                      authority = Option.some(state);
                    } else if (recorded !== undefined) {
                      const skills = { ...recorded.skills };
                      delete skills[entry.name];
                      state = yield* save({
                        ...state,
                        targets: {
                          ...state.targets,
                          [manifest.targetId]: { path: target.rootPath, skills },
                        },
                      });
                      authority = Option.some(state);
                    }
                    if (entry.kind === "refresh-copy") {
                      const actual = yield* ownership.inspect(target, entry.name, {
                        kind: "copy",
                        snapshot: entry.skill.snapshot,
                      });
                      if (
                        actual.kind !== "copy" ||
                        !sameDigest(actual.digest, entry.skill.snapshot.digest)
                      ) {
                        return yield* TargetOwnershipError.make({
                          path: destination,
                          reason: "Refreshed copy could not be verified.",
                        });
                      }
                    } else if (Option.isSome(yield* evidence.optional(destination))) {
                      return yield* TargetOwnershipError.make({
                        path: destination,
                        reason:
                          "Removed path unexpectedly reappeared; preserve it and inspect ownership.",
                      });
                    }
                    yield* targets.verifySaved(target, manifest, authority);
                    if (backup !== undefined) {
                      const prior = backup;
                      yield* Effect.gen(function* () {
                        if (!sameDigest(yield* toolbox.digest(prior.path), prior.digest)) {
                          return yield* TargetOwnershipError.make({
                            path: prior.path,
                            reason: "Retained prior copy changed; preserve it.",
                          });
                        }
                        yield* writes.removeDirectory(prior.path, prior.identity);
                        backups = backups.filter((entry) => entry.path !== prior.path);
                      }).pipe(
                        Effect.catch((error) =>
                          Effect.sync(() => {
                            retained.push({ path: prior.path, reason: String(error) });
                          }),
                        ),
                      );
                    }
                  }),
                );
                yield* report(entry.name, "Changed");
                completed.push({
                  name: entry.name,
                  status: entry.kind === "refresh-copy" ? "refreshed" : "removed",
                });
                changed = true;
              }
              if (moved && !changed && manifest !== undefined) {
                const { targetId } = manifest;
                const recorded = state.targets[targetId];
                if (recorded !== undefined) {
                  yield* publish((save) =>
                    save({
                      ...state,
                      targets: {
                        ...state.targets,
                        [targetId]: { ...recorded, path: target.rootPath },
                      },
                    }),
                  );
                }
              }
              return { target, reconciled: moved, outcomes: completed, retained };
            }),
        );
      });
      return yield* perform.pipe(
        Effect.onExit(() =>
          Effect.gen(function* () {
            for (const entry of staging) {
              yield* Effect.gen(function* () {
                if (Option.isNone(yield* evidence.optional(entry.path))) {
                  return;
                }
                if (!sameDigest(yield* toolbox.digest(entry.path), entry.digest)) {
                  retained.push({
                    path: entry.path,
                    reason: "Prepared content changed; preserved.",
                  });
                  return;
                }
                yield* writes.removeDirectory(entry.path, entry.identity);
              }).pipe(
                Effect.catch((error) =>
                  Effect.sync(() => {
                    retained.push({ path: entry.path, reason: String(error) });
                  }),
                ),
              );
            }
            if (stagingParent !== undefined) {
              const parent = stagingParent;
              yield* Effect.gen(function* () {
                if ((yield* fs.readDirectory(parent.path)).length === 0) {
                  yield* writes.removeDirectory(parent.path, parent.identity);
                } else {
                  retained.push({
                    path: parent.path,
                    reason: "Contains retained material; preserved.",
                  });
                }
              }).pipe(
                Effect.catch((error) =>
                  Effect.sync(() => {
                    retained.push({ path: parent.path, reason: String(error) });
                  }),
                ),
              );
            }
          }),
        ),
        Effect.tapError((error) =>
          action === "remove"
            ? Effect.logDebug("Skill removal diagnostic", error, {
                completed,
                failed,
                backups,
                retained,
              })
            : Effect.void,
        ),
        Effect.mapError((error) => {
          if (error._tag === "RegistryInputError" && !published) {
            return error;
          }
          if (action === "remove") {
            const issue = error._tag === "TargetOwnershipError" ? error.issue : undefined;
            const detail =
              issue === "edited"
                ? "The installed copy has local edits. Back up those edits before removing it."
                : issue === "replaced"
                  ? "The installed link or folder has been replaced. Preserve its contents and resolve the replacement before retrying."
                  : issue === "changed"
                    ? "The installation changed during removal. Its replacement was preserved; check it before retrying."
                    : "The installation could not be safely checked or updated. Check its files, installation records, and write permissions before retrying.";
            return SkillRemovalError.make({
              reason: `Could not remove ${failed === "preflight" ? "the selected skills" : failed}. ${detail} ${activationFailure({ completed, failed, published })} ${published ? "Removal may be incomplete. Inspect the remaining installations before retrying." : "No skills were removed from this target."}`,
            });
          }
          return RegistryError.make({
            path: error._tag === "TargetOwnershipError" ? error.path : target.manifestPath,
            reason: `${error._tag === "TargetOwnershipError" ? error.reason : error.message} ${activationFailure({ completed, failed, published })} ${published ? manualRecovery([locations.state, target.manifestPath, ...prepared.map((entry) => path.join(target.skillsPath, entry.name)), ...backups.map((entry) => entry.path), ...retained.map((entry) => entry.path)]) : "No changes were saved to the selected skills."}${backups.length > 0 ? ` Prior copies retained where still present: ${backups.map((entry) => entry.path).join(", ")}. Verify baseline bytes before repair.` : ""}${retained.length > 0 ? ` Retained: ${retained.map((entry) => `${entry.path}: ${entry.reason}`).join("; ")}` : ""}`,
          });
        }),
      );
    });
  const runRemoval = (
    input: ActivationMaintenanceInput,
    preparation?: { readonly manifest: TargetManifest; readonly validateOnly: boolean },
  ) =>
    run("remove", input, preparation).pipe(
      Effect.tapError((error) => Effect.logDebug("Skill removal failed", error)),
      Effect.mapError((error) =>
        error._tag === "RegistryInputError" || error._tag === "SkillRemovalError"
          ? error
          : SkillRemovalError.make({
              reason:
                "Could not verify the selected target's skill installation records. Check that the project is accessible and its records are consistent before retrying. No skills were removed from this target.",
            }),
      ),
    );
  return {
    refresh: (input: ActivationMaintenanceInput) => run("refresh", input),
    remove: (input: ActivationMaintenanceInput) => runRemoval(input),
    prepareRemove: Effect.fnUntraced(function* (
      input: ActivationMaintenanceInput,
      manifest: TargetManifest,
    ) {
      yield* runRemoval(input, { manifest, validateOnly: true });
      return { execute: runRemoval(input, { manifest, validateOnly: false }) };
    }),
  };
});

export class SkillActivationMaintenance extends Context.Service<
  SkillActivationMaintenance,
  Effect.Success<typeof makeSkillActivationMaintenance>
>()("@urban/dotai-core/internal/skills/SkillActivationMaintenance") {
  static readonly layer = Layer.effect(SkillActivationMaintenance, makeSkillActivationMaintenance);
}
