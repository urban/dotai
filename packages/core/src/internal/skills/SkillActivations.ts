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
import {
  TargetManifestSchema,
  TargetOwnership,
  TargetOwnershipError,
} from "../activation-ownership/TargetOwnership.js";
import { PathEvidence } from "../filesystem/PathEvidence.js";
import { SafeWrites } from "../filesystem/SafeWrites.js";
import { Registry } from "../registry/Registry.js";
import { manualRecovery, RegistryError, RegistryInputError } from "../registry/RegistryError.js";
import { sameOrigin, SkillNameSchema, TargetIdSchema } from "../registry/RegistryState.js";
import { RegistryStore } from "../registry/RegistryStore.js";
import { decodeAgentSkillManifest } from "../source/AgentSkillManifest.js";
import { sameDigest, Toolbox } from "../toolbox/Toolbox.js";
import { ActivationTarget } from "./ActivationTarget.js";

type SkillName = typeof SkillNameSchema.Type;
type ActivationTargetInput = import("./ActivationTarget.js").ActivationTargetInput;
type Activation = import("../activation-ownership/TargetOwnership.js").Activation;
type OwnedPath = import("../activation-ownership/TargetOwnership.js").OwnedPath;
type RegisteredSkill = import("../registry/Registry.js").RegisteredSkill;
type PathIdentity = import("../filesystem/PathEvidence.js").PathIdentity;
type ToolboxDigest = import("../toolbox/Toolbox.js").ToolboxDigest;

export type ActivationListEntry = import("../../Skills.js").ActivationListEntry;
export type ActivationOutcome = import("../../Skills.js").ActivationOutcome;
export type ActivationRetained = import("../../Skills.js").ActivationRetained;

type PreparedActivation = {
  readonly name: SkillName;
  readonly skill: RegisteredSkill;
  readonly reference: string;
} & (
  | {
      readonly kind: "existing";
      readonly activation: Activation;
      readonly observed: Exclude<OwnedPath, { readonly kind: "missing" }>;
    }
  | { readonly kind: "link" }
  | { readonly kind: "copy"; readonly staged: string }
);

const makeSkillActivations = Effect.gen(function* () {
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

  const inventory = Effect.fnUntraced(function* (input: ActivationTargetInput) {
    const target = yield* targets.resolve(input);
    const manifest = yield* ownership.read(target);
    const state = yield* store.read;
    const moved = yield* targets.checkIdentity(target, manifest, state);
    const entries: Array<ActivationListEntry> = [];
    if (Option.isSome(manifest)) {
      for (const [name, activation] of Records.toEntries(manifest.value.skills).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      )) {
        const entry = yield* Effect.gen(function* (): Effect.fn.Return<
          Omit<ActivationListEntry, "sourceLabel">,
          | TargetOwnershipError
          | import("effect/PlatformError").PlatformError
          | import("../source/AgentSkillManifest.js").AgentSkillManifestDecodeError
        > {
          const actual = yield* ownership.inspect(target, name, activation);
          if (actual.kind === "missing") {
            return {
              name,
              mode: activation.kind,
              state: "missing",
              description: "",
              internal: false,
              detail:
                activation.kind === "link"
                  ? "The target link is missing, but the skill is still recorded as installed."
                  : "The installed copy is missing. Refresh to recreate it from an available source, or remove to clear this target's activation record.",
            };
          }
          const metadata =
            activation.kind === "copy"
              ? Option.getOrUndefined(
                  yield* decodeAgentSkillManifest(
                    yield* fs.readFileString(path.join(target.skillsPath, name, "SKILL.md")),
                  ).pipe(Effect.option),
                )
              : undefined;
          if (
            activation.kind === "copy" &&
            actual.kind === "copy" &&
            !sameDigest(actual.digest, activation.snapshot.digest)
          ) {
            return {
              name,
              mode: "copy",
              state: "locally modified",
              description: metadata?.description ?? "",
              internal: metadata?.metadata.internal ?? false,
              detail: "Back up your local edits before refreshing or removing this copy.",
            };
          }
          if (activation.kind === "link") {
            const current = Option.getOrUndefined(state);
            const registration =
              current === undefined
                ? undefined
                : Option.getOrUndefined(Records.get(current.entries, name));
            if (current === undefined || registration === undefined) {
              return yield* TargetOwnershipError.make({
                path: target.manifestPath,
                reason: `Link ${name} has no matching registry authority.`,
              });
            }
            const owned = yield* registry.ownedReference(name, registration).pipe(
              Effect.mapError((error) =>
                TargetOwnershipError.make({
                  path: path.join(target.skillsPath, name),
                  reason: String(error),
                }),
              ),
            );
            if (actual.kind !== "link" || actual.target !== owned.reference) {
              return yield* TargetOwnershipError.make({
                path: path.join(target.skillsPath, name),
                reason: "Owned link destination differs from the registered reference.",
              });
            }
          }
          if (metadata !== undefined && metadata.name !== name) {
            return yield* TargetOwnershipError.make({
              path: path.join(target.skillsPath, name),
              reason: "Copy name and manifest identity differ.",
            });
          }
          const available = yield* registry.inspect(name).pipe(
            Effect.match({
              onSuccess: (
                skill,
              ):
                | { readonly kind: "available"; readonly skill: RegisteredSkill }
                | { readonly kind: "unavailable"; readonly reason: string } => ({
                kind: "available",
                skill,
              }),
              onFailure: (
                error,
              ):
                | { readonly kind: "available"; readonly skill: RegisteredSkill }
                | { readonly kind: "unavailable"; readonly reason: string } => {
                if (error._tag === "RegistryInputError") {
                  return { kind: "unavailable", reason: "This skill is no longer registered." };
                }
                if (error._tag === "PlatformError") {
                  if (error.reason._tag === "NotFound") {
                    return {
                      kind: "unavailable",
                      reason: "The registered source files could not be found.",
                    };
                  }
                  if (error.reason._tag === "PermissionDenied") {
                    return {
                      kind: "unavailable",
                      reason: "Permission to read the registered source was denied.",
                    };
                  }
                }
                return {
                  kind: "unavailable",
                  reason: "The registered source could not be read or validated.",
                };
              },
            }),
          );
          if (available.kind === "unavailable") {
            return {
              name,
              mode: activation.kind,
              state: "unavailable",
              description: metadata?.description ?? "",
              internal: metadata?.metadata.internal ?? false,
              detail: `${available.reason} ${
                activation.kind === "link"
                  ? "Restore the source to use this skill. Removing it detaches this target without deleting the source or unregistering the skill."
                  : "The installed copy is still usable, but cannot be refreshed until the source is available. Removing it deletes only this target's copy."
              }`,
            };
          }
          const skill = available.skill;
          if (
            activation.kind === "copy" &&
            !(yield* registry.matchesSource(name, activation.snapshot).pipe(
              Effect.mapError((error) =>
                TargetOwnershipError.make({
                  path: path.join(target.skillsPath, name),
                  reason: String(error),
                }),
              ),
            ))
          ) {
            return {
              name,
              mode: "copy",
              state: "identity conflict",
              description: metadata?.description ?? "",
              internal: metadata?.metadata.internal ?? false,
              detail:
                "Same registered name now identifies a different origin; it cannot refresh this snapshot.",
            };
          }
          return {
            name,
            mode: activation.kind,
            state:
              activation.kind === "copy" &&
              !sameDigest(activation.snapshot.digest, skill.snapshot.digest)
                ? "available"
                : "current",
            description: metadata?.description ?? skill.description,
            internal: metadata?.metadata.internal ?? skill.internal,
            detail:
              activation.kind === "link"
                ? "Live registered content; source edits may affect every linked target."
                : "Independent snapshot; refresh explicitly to advance it.",
          };
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed<Omit<ActivationListEntry, "sourceLabel">>({
              name,
              mode: activation.kind,
              state: "invalid",
              description: "",
              internal: false,
              detail: String(error),
            }),
          ),
        );
        const origin =
          activation.kind === "copy"
            ? activation.snapshot
            : Option.isSome(state)
              ? Option.getOrUndefined(Records.get(state.value.entries, name))
              : undefined;
        entries.push({
          ...entry,
          sourceLabel:
            origin === undefined
              ? "Registered source unavailable"
              : `${origin.kind === "local" ? "live local" : "managed Git"}: ${origin.kind === "local" ? origin.path : origin.url}`,
        });
      }
    }
    const directory = yield* evidence.optional(target.skillsPath);
    if (Option.isSome(directory)) {
      for (const name of (yield* fs.readDirectory(target.skillsPath)).sort()) {
        if (Option.isNone(manifest) || !Object.hasOwn(manifest.value.skills, name)) {
          const valid = yield* Effect.gen(function* () {
            const skillPath = path.join(target.skillsPath, name);
            if ((yield* fs.stat(skillPath)).type !== "Directory") {
              return false;
            }
            const manifestPath = path.join(skillPath, "SKILL.md");
            if ((yield* fs.stat(manifestPath)).type !== "File") {
              return false;
            }
            yield* decodeAgentSkillManifest(yield* fs.readFileString(manifestPath));
            return true;
          }).pipe(Effect.orElseSucceed(() => false));
          if (!valid) {
            continue;
          }
          entries.push({
            name,
            mode: "unmanaged",
            state: "unmanaged",
            description: "",
            sourceLabel: "Unmanaged path",
            internal: false,
            detail: "Not owned by Dotai; preserved.",
          });
        }
      }
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    return { target, entries, manifest, state, moved };
  });

  const inspect = (input: ActivationTargetInput) =>
    inventory(input).pipe(
      Effect.map(({ target, entries }) => ({ target, entries, reconciled: false })),
    );

  const list = Effect.fnUntraced(function* (input: ActivationTargetInput) {
    // Finish the inventory before committing a move so a failed scan never consumes the notice.
    const { target, entries, manifest, state, moved } = yield* inventory(input);
    if (!moved || Option.isNone(manifest)) {
      return { target, reconciled: false, entries };
    }
    const { targetId } = manifest.value;
    yield* store.withWriter(
      Option.map(state, (value) => value.generation),
      (current, publish) =>
        Effect.gen(function* () {
          const observed = yield* ownership.read(target);
          if (!Equal.equals(observed, manifest)) {
            return yield* TargetOwnershipError.make({
              path: target.manifestPath,
              reason: "Target ownership changed during location reconciliation; retry.",
            });
          }
          yield* targets.checkIdentity(target, observed, Option.some(current));
          const previous = current.targets[targetId];
          if (previous === undefined) {
            return yield* TargetOwnershipError.make({
              path: target.manifestPath,
              reason: "Moved target no longer has known central usage.",
            });
          }
          yield* publish((save) =>
            save({
              ...current,
              targets: {
                ...current.targets,
                [targetId]: { ...previous, path: target.rootPath },
              },
            }),
          );
        }),
    );
    return { target, reconciled: true, entries };
  });

  const add = Effect.fnUntraced(function* (
    input: ActivationTargetInput & {
      readonly names: ReadonlyArray<string>;
      readonly mode: "link" | "copy";
    },
  ) {
    const target = yield* targets.resolve(input);
    const initialManifest = yield* ownership.read(target);
    const initialState = yield* store.read;
    const centralPaths = yield* store.locations;
    const moved = yield* targets.checkIdentity(target, initialManifest, initialState);
    const prepared: Array<PreparedActivation> = [];
    const completed: Array<ActivationOutcome> = [];
    const retained: Array<ActivationRetained> = [];
    const staging: Array<{
      readonly path: string;
      readonly identity: PathIdentity;
      readonly digest: ToolboxDigest;
    }> = [];
    let parent: { readonly path: string; readonly identity: PathIdentity } | undefined;
    let failed = "preflight";
    let published = false;
    const perform = Effect.gen(function* () {
      const names = [...new Set(input.names)];
      const report = yield* (yield* BatchProgress)(names);
      for (const requested of names) {
        failed = requested;
        yield* report(requested, "Checking");
        const name = yield* Schema.decodeEffect(SkillNameSchema)(requested).pipe(
          Effect.mapError(() =>
            RegistryInputError.make({ reason: `Invalid registered name ${requested}.` }),
          ),
        );
        const skill = yield* registry.inspect(name);
        const reference = yield* registry.reference(name);
        const existing = Option.isSome(initialManifest)
          ? Option.getOrUndefined(Records.get(initialManifest.value.skills, name))
          : undefined;
        const destination = path.join(target.skillsPath, name);
        if (existing !== undefined) {
          if (existing.kind !== input.mode) {
            return yield* TargetOwnershipError.make({
              path: destination,
              reason: `Remove the existing ${existing.kind} before adding this skill as a ${input.mode}.`,
            });
          }
          const actual = yield* ownership.inspect(target, name, existing);
          if (
            actual.kind === "missing" ||
            (actual.kind === "link" && actual.target !== reference) ||
            (existing.kind === "copy" &&
              (actual.kind !== "copy" ||
                !sameDigest(actual.digest, existing.snapshot.digest) ||
                !(yield* registry.matchesSource(name, existing.snapshot))))
          ) {
            return yield* TargetOwnershipError.make({
              path: destination,
              reason:
                "Existing activation is missing, edited, or has conflicting source/link identity. Preserve it and reconcile before retrying.",
            });
          }
          prepared.push({
            name,
            skill,
            reference,
            kind: "existing",
            activation: existing,
            observed: actual,
          });
          yield* report(name, "Unchanged");
          continue;
        }
        if (Option.isSome(yield* evidence.optional(destination))) {
          return yield* TargetOwnershipError.make({
            path: destination,
            reason: "Unmanaged destination collision; Dotai will not adopt or replace it.",
          });
        }
        if (input.mode === "copy") {
          if (parent === undefined) {
            const directory = path.join(
              target.rootPath,
              ".agents",
              `.dotai-stage-${yield* secureRandom.uuidV4()}`,
            );
            yield* fs.makeDirectory(path.dirname(directory), { recursive: true });
            yield* fs.makeDirectory(directory, { mode: 0o700 });
            parent = { path: directory, identity: yield* evidence.inspect(directory) };
          }
          yield* report(name, "Preparing");
          const capture = yield* registry.capture(name, parent.path);
          staging.push({
            path: capture.path,
            identity: yield* evidence.inspect(capture.path),
            digest: capture.digest,
          });
          prepared.push({
            name,
            skill: capture.skill,
            reference,
            kind: "copy",
            staged: capture.path,
          });
        } else {
          prepared.push({ name, skill, reference, kind: "link" });
        }
        yield* report(name, "Queued");
      }
      if (prepared.length === 0) {
        return { target, reconciled: false, outcomes: completed, retained };
      }
      return yield* store.withWriter(
        Option.map(initialState, (state) => state.generation),
        (current, publish) =>
          Effect.gen(function* () {
            const observedManifest = yield* ownership.read(target);
            if (!Equal.equals(observedManifest, initialManifest)) {
              return yield* TargetOwnershipError.make({
                path: target.manifestPath,
                reason: "Target ownership changed during preparation; retry before publication.",
              });
            }
            yield* targets.checkIdentity(target, observedManifest, Option.some(current));
            for (const entry of prepared) {
              const available = yield* registry.inspect(entry.name);
              if (
                available.registrationId !== entry.skill.registrationId ||
                !sameOrigin(available.snapshot, entry.skill.snapshot) ||
                !sameDigest(available.snapshot.digest, entry.skill.snapshot.digest)
              ) {
                return yield* RegistryError.make({
                  reason: `${entry.name} registered content changed during preparation; retry before publication.`,
                });
              }
              const actual = yield* evidence.optional(path.join(target.skillsPath, entry.name));
              if (entry.kind !== "existing") {
                if (Option.isSome(actual)) {
                  return yield* TargetOwnershipError.make({
                    path: path.join(target.skillsPath, entry.name),
                    reason: "Destination appeared during preparation; no publication performed.",
                  });
                }
              } else {
                if (
                  Option.isNone(actual) ||
                  actual.value.dev !== entry.observed.identity.dev ||
                  actual.value.ino !== entry.observed.identity.ino
                ) {
                  return yield* TargetOwnershipError.make({
                    path: path.join(target.skillsPath, entry.name),
                    reason: "Owned path identity changed during preparation.",
                  });
                }
                const owned = yield* ownership.inspect(target, entry.name, entry.activation);
                if (
                  (owned.kind === "link" && owned.target !== entry.reference) ||
                  (entry.activation.kind === "copy" &&
                    (owned.kind !== "copy" ||
                      !sameDigest(owned.digest, entry.activation.snapshot.digest)))
                ) {
                  return yield* TargetOwnershipError.make({
                    path: path.join(target.skillsPath, entry.name),
                    reason: "Owned path bytes or link destination changed during preparation.",
                  });
                }
              }
              if (
                entry.kind === "copy" &&
                !sameDigest(yield* toolbox.digest(entry.staged), entry.skill.snapshot.digest)
              ) {
                return yield* TargetOwnershipError.make({
                  path: entry.staged,
                  reason: "Prepared snapshot changed before publication.",
                });
              }
            }
            let state = current;
            let manifest = Option.isSome(initialManifest)
              ? initialManifest.value
              : TargetManifestSchema.make({
                  version: 2,
                  targetId: TargetIdSchema.make(yield* secureRandom.uuidV4()),
                  skills: {},
                });
            let changed = false;
            for (const entry of prepared) {
              failed = entry.name;
              if (entry.kind === "existing") {
                completed.push({ name: entry.name, mode: input.mode, status: "unchanged" });
                continue;
              }
              yield* report(entry.name, "Applying");
              const destination = path.join(target.skillsPath, entry.name);
              if (Option.isSome(yield* evidence.optional(destination))) {
                return yield* TargetOwnershipError.make({
                  path: destination,
                  reason: "Destination appeared before publication; preserved.",
                });
              }
              yield* publish((save) =>
                Effect.gen(function* () {
                  yield* fs.makeDirectory(target.skillsPath, { recursive: true });
                  published = true;
                  if (entry.kind === "link") {
                    yield* writes.publishLink(destination, entry.reference);
                  } else {
                    yield* fs.rename(entry.staged, destination);
                  }
                  const activation: Activation =
                    input.mode === "link"
                      ? {
                          kind: "link",
                          registryId: state.registryId,
                          registrationId: entry.skill.registrationId,
                        }
                      : { kind: "copy", snapshot: entry.skill.snapshot };
                  manifest = yield* targets.save(target, {
                    ...manifest,
                    skills: { ...manifest.skills, [entry.name]: activation },
                  });
                  state = yield* save({
                    ...state,
                    targets: {
                      ...state.targets,
                      [manifest.targetId]: {
                        path: target.rootPath,
                        skills: {
                          ...state.targets[manifest.targetId]?.skills,
                          [entry.name]: {
                            mode: input.mode,
                            registrationId: entry.skill.registrationId,
                          },
                        },
                      },
                    },
                  });
                  const actual = yield* ownership.inspect(target, entry.name, activation);
                  if (
                    (activation.kind === "link" &&
                      (actual.kind !== "link" || actual.target !== entry.reference)) ||
                    (activation.kind === "copy" &&
                      (actual.kind !== "copy" ||
                        !sameDigest(actual.digest, activation.snapshot.digest)))
                  ) {
                    return yield* TargetOwnershipError.make({
                      path: destination,
                      reason:
                        "Published activation could not be verified against saved ownership/usage.",
                    });
                  }
                  yield* targets.verifySaved(target, manifest, Option.some(state));
                }),
              );
              changed = true;
              yield* report(entry.name, "Changed");
              completed.push({ name: entry.name, mode: input.mode, status: "added" });
            }
            if (moved && !changed) {
              const previous = state.targets[manifest.targetId];
              if (previous !== undefined) {
                yield* publish((save) =>
                  save({
                    ...state,
                    targets: {
                      ...state.targets,
                      [manifest.targetId]: { ...previous, path: target.rootPath },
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
              const actual = yield* evidence.optional(entry.path);
              if (Option.isNone(actual)) {
                return;
              }
              if (!sameDigest(yield* toolbox.digest(entry.path), entry.digest)) {
                retained.push({
                  path: entry.path,
                  reason: "Prepared bytes changed; preserved for inspection.",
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
          if (parent !== undefined) {
            const directory = parent;
            yield* Effect.gen(function* () {
              if ((yield* fs.readDirectory(directory.path)).length === 0) {
                yield* writes.removeDirectory(directory.path, directory.identity);
              } else {
                retained.push({
                  path: directory.path,
                  reason: "Contains retained material; preserved.",
                });
              }
            }).pipe(
              Effect.catch((error) =>
                Effect.sync(() => {
                  retained.push({ path: directory.path, reason: String(error) });
                }),
              ),
            );
          }
        }),
      ),
      Effect.mapError((error) =>
        error._tag === "RegistryInputError" && !published
          ? error
          : RegistryError.make({
              path: error._tag === "TargetOwnershipError" ? error.path : target.manifestPath,
              reason: `${error._tag === "TargetOwnershipError" ? error.reason : error.message} ${activationFailure({ completed, failed, published })} ${published ? manualRecovery([centralPaths.state, target.manifestPath, ...prepared.map((entry) => path.join(target.skillsPath, entry.name)), ...retained.map((entry) => entry.path)]) : "No changes were saved to the selected skills."}${retained.length > 0 ? ` Retained: ${retained.map((entry) => `${entry.path}: ${entry.reason}`).join("; ")}` : ""}`,
            }),
      ),
    );
  });
  return { add, inspect, list };
});

export class SkillActivations extends Context.Service<
  SkillActivations,
  Effect.Success<typeof makeSkillActivations>
>()("@urban/dotai-core/internal/skills/SkillActivations") {
  static readonly layer = Layer.effect(SkillActivations, makeSkillActivations);
}
