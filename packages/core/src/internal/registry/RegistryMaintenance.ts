import { SecureRandom } from "effect/crypto";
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
import { PathEvidence } from "../filesystem/PathEvidence.js";
import { SafeWrites } from "../filesystem/SafeWrites.js";
import { TargetOwnership } from "../activation-ownership/TargetOwnership.js";
import { sameDigest, Toolbox } from "../toolbox/Toolbox.js";
import { Registry } from "./Registry.js";
import {
  RegistryError,
  RegistryInputError,
  manualRecovery,
  registryFailureReason,
} from "./RegistryError.js";
import { RegistrySource } from "./RegistrySource.js";
import { RegistrationSchema, SkillNameSchema, sameOrigin } from "./RegistryState.js";
import { RegistryStore, validateCentralState } from "./RegistryStore.js";
import { BatchProgress } from "../../CoreConfig.js";

type SkillName = typeof SkillNameSchema.Type;
type TargetId = import("./RegistryState.js").TargetId;
type Registration = import("./RegistryState.js").Registration;
type CentralState = import("./RegistryState.js").CentralState;
type OwnedReference = Effect.Success<ReturnType<Registry["Service"]["ownedReference"]>>;
type ToolboxDigest = import("../toolbox/Toolbox.js").ToolboxDigest;
type PathIdentity = import("../filesystem/PathEvidence.js").PathIdentity;
export type RegistryUpdateInput = import("../../Registry.js").RegistryUpdateInput;
export type RegistryOutcome = import("../../Registry.js").RegistryOutcome;
type PreparedUpdate = {
  readonly name: SkillName;
  readonly previous: Registration;
  readonly registration: Registration;
  readonly owned: OwnedReference;
  readonly observedDigest: ToolboxDigest;
  readonly staged: string | undefined;
  readonly stagedIdentity: PathIdentity | undefined;
  readonly previousIdentity: PathIdentity;
};

const requireRegistration = Effect.fnUntraced(function* (
  state: Option.Option<CentralState>,
  name: string,
) {
  if (Option.isSome(state) && Schema.is(SkillNameSchema)(name)) {
    const registration = Records.get(state.value.entries, name);
    if (Option.isSome(registration)) {
      return { name, registration: registration.value };
    }
  }
  return yield* RegistryInputError.unknownRegistration(name);
});

const usageCounts = (state: CentralState, name: SkillName) => {
  const usage = Object.values(state.targets).flatMap((target) =>
    Option.toArray(Records.get(target.skills, name)),
  );
  return {
    knownLinks: usage.filter((entry) => entry.mode === "link").length,
    knownCopies: usage.filter((entry) => entry.mode === "copy").length,
  };
};
const makeRegistryMaintenance = Effect.gen(function* () {
  const registry = yield* Registry;
  const store = yield* RegistryStore;
  const source = yield* RegistrySource;
  const toolbox = yield* Toolbox;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const secureRandom = yield* SecureRandom.SecureRandom;
  const evidence = yield* PathEvidence;
  const writes = yield* SafeWrites;
  const targets = yield* TargetOwnership;
  const cleanupRevision = Effect.fnUntraced(
    function* (
      location: string,
      identity: PathIdentity,
      digest: ToolboxDigest,
      state: CentralState,
    ) {
      if (!sameDigest(yield* toolbox.digest(location), digest)) {
        return yield* RegistryError.make({
          path: location,
          reason: "Prior content changed or includes local edits; retained for inspection.",
        });
      }
      for (const [name, registration] of Records.toEntries(state.entries)) {
        if ((yield* registry.ownedReference(name, registration)).destination === location) {
          return yield* RegistryError.make({
            path: location,
            reason: "Prior revision remains referenced; cleanup refused.",
          });
        }
      }
      yield* writes.removeDirectory(location, identity);
    },
    (operation, location) =>
      Effect.match(operation, {
        onSuccess: () => undefined,
        onFailure: (error) =>
          error._tag === "RegistryError" && error.path === location
            ? error.reason
            : registryFailureReason(error),
      }),
  );
  const list = Effect.fnUntraced(function* () {
    const state = yield* store.read;
    const statuses = yield* registry.status();
    const entries = statuses.map((entry) => {
      const name = entry.state === "available" ? entry.skill.name : entry.name;
      const registration = Option.isSome(state)
        ? Option.getOrUndefined(Records.get(state.value.entries, name))
        : undefined;
      return {
        ...entry,
        lastObserved:
          registration?.kind === "local" ? registration.observedDigest : registration?.digest,
        changed:
          entry.state === "available" &&
          registration?.kind === "local" &&
          !sameDigest(entry.skill.snapshot.digest, registration.observedDigest),
        ...(Option.isSome(state)
          ? usageCounts(state.value, name)
          : { knownLinks: 0, knownCopies: 0 }),
      };
    });
    const paths = yield* store.locations;
    const unmanaged: Array<{
      readonly state: "unmanaged";
      readonly name: string;
      readonly reason: string;
    }> = [];
    const directory = yield* evidence.optional(paths.entries);
    if (Option.isSome(directory)) {
      if (!directory.value.isDirectory() || (yield* fs.realPath(paths.entries)) !== paths.entries) {
        return yield* RegistryError.make({
          path: paths.entries,
          reason: "Registry entry storage is replaced or traverses a link.",
        });
      }
      for (const name of (yield* fs.readDirectory(paths.entries)).sort()) {
        if (Option.isNone(state) || !Object.hasOwn(state.value.entries, name)) {
          unmanaged.push({
            state: "unmanaged",
            name,
            reason:
              "Unmanaged/orphaned registry path; preserve it and inspect ownership before retrying.",
          });
        }
      }
    }
    return [...entries, ...unmanaged];
  });

  const relocate = Effect.fnUntraced(function* (input: RegistryUpdateInput) {
    const requested = input.names[0];
    if (
      input.names.length !== 1 ||
      requested === undefined ||
      input.path === undefined ||
      input.discardLocalChanges === true
    ) {
      return yield* RegistryInputError.make({
        reason:
          "--path requires exactly one explicit registered name and cannot use --discard-local-changes.",
      });
    }
    const report = yield* (yield* BatchProgress)([requested]);
    yield* report(requested, "Checking");
    const initial = yield* store.read;
    const { name, registration: previous } = yield* requireRegistration(initial, requested);
    if (previous.kind !== "local") {
      return yield* RegistryInputError.make({
        reason: "--path can relocate only live local registrations, never managed Git content.",
      });
    }
    const paths = yield* store.locations;
    // Ownership only: the former toolbox is allowed to be absent.
    const owned = yield* registry.ownedReference(name, previous);
    const destination = yield* source.localToolbox(input.path, name);
    const digest = yield* toolbox.digest(destination.root);
    const identity = yield* evidence.inspect(destination.root);
    const registration = RegistrationSchema.make({
      ...destination.origin,
      registrationId: previous.registrationId,
      observedDigest: digest,
      previousOrigins: [
        ...previous.previousOrigins,
        {
          kind: previous.kind,
          path: previous.path,
          skillPath: previous.skillPath,
          skillName: previous.skillName,
        },
      ].filter(
        (origin, index, origins) =>
          !sameOrigin(origin, destination.origin) &&
          !origins.slice(0, index).some((earlier) => sameOrigin(earlier, origin)),
      ),
    });
    let phase = "revalidation before publication";
    return yield* store
      .withWriter(
        Option.map(initial, (state) => state.generation),
        (current, publish) =>
          Effect.gen(function* () {
            const validated = yield* source.localToolbox(destination.root, name);
            const latest = yield* evidence.inspect(validated.root);
            if (
              validated.root !== destination.root ||
              latest.dev !== identity.dev ||
              latest.ino !== identity.ino ||
              !sameDigest(yield* toolbox.digest(validated.root), digest)
            ) {
              return yield* RegistryError.make({
                path: destination.root,
                reason: "Destination changed during relocation preparation; retry.",
              });
            }
            const actual = yield* registry.ownedReference(name, previous);
            if (
              actual.identity.dev !== owned.identity.dev ||
              actual.identity.ino !== owned.identity.ino ||
              actual.destination !== owned.destination
            ) {
              return yield* RegistryError.make({
                path: owned.reference,
                reason: "Registry reference changed during relocation preparation; retry.",
              });
            }
            const next = yield* validateCentralState({
              ...current,
              entries: { ...current.entries, [name]: registration },
            });
            const counts = usageCounts(current, name);
            if (Equal.equals(previous, registration)) {
              yield* report(name, "Unchanged");
              return [
                { name, status: "unchanged", ...counts, retained: [] } satisfies RegistryOutcome,
              ];
            }
            phase = "publishing registry reference";
            yield* report(name, "Applying");
            yield* publish((save) =>
              Effect.gen(function* () {
                yield* writes.publishLink(owned.reference, destination.root);
                phase = "saving relocation authority";
                yield* save(next);
                phase = "verifying relocation";
                yield* registry.verifyReference(name, registration);
                if (!sameDigest(yield* toolbox.digest(owned.reference), digest)) {
                  return yield* RegistryError.make({
                    path: owned.reference,
                    reason: "Destination changed after publication.",
                  });
                }
              }),
            );
            yield* report(name, "Changed");
            return [{ name, status: "updated", ...counts, retained: [] } satisfies RegistryOutcome];
          }),
      )
      .pipe(
        Effect.mapError((error) =>
          RegistryError.make({
            path: paths.state,
            reason: `${String(error)} Completed: none. Failed: ${name} (${phase}). Former source: ${owned.destination}; validated destination: ${destination.root}. Publication and authority may differ; neither source was modified. Inspect the registry link and this registration's source/history before retrying. ${manualRecovery([paths.state, owned.reference, owned.destination, destination.root])}`,
          }),
        ),
      );
  });

  const update = (input: RegistryUpdateInput) => {
    if (input.path !== undefined) {
      return relocate(input);
    }
    const stagingParents = new Map<string, PathIdentity>();
    const captures = new Map<
      string,
      { readonly name: SkillName; readonly digest: ToolboxDigest; readonly identity: PathIdentity }
    >();
    const cleanupPreparation = Effect.gen(function* () {
      const retained: Array<{ readonly path: string; readonly reason: string }> = [];
      for (const [location, baseline] of captures) {
        const result = yield* Effect.gen(function* () {
          if (Option.isNone(yield* evidence.optional(location))) {
            return;
          }
          if (!sameDigest(yield* toolbox.digest(location), baseline.digest)) {
            return yield* RegistryError.make({
              path: location,
              reason: "Private capture changed; cleanup refused.",
            });
          }
          yield* writes.removeDirectory(location, baseline.identity);
        }).pipe(Effect.match({ onSuccess: () => undefined, onFailure: String }));
        if (result !== undefined) {
          retained.push({ path: location, reason: result });
        }
      }
      for (const [parent, expected] of stagingParents) {
        const result = yield* Effect.gen(function* () {
          const actual = yield* evidence.optional(parent);
          if (Option.isNone(actual)) {
            return;
          }
          if (
            actual.value.dev !== expected.dev ||
            actual.value.ino !== expected.ino ||
            !actual.value.isDirectory()
          ) {
            return yield* RegistryError.make({
              path: parent,
              reason: "Private staging parent was replaced; cleanup refused.",
            });
          }
          yield* writes.removeEmptyDirectory(parent);
        }).pipe(Effect.match({ onSuccess: () => undefined, onFailure: String }));
        if (result !== undefined) {
          retained.push({ path: parent, reason: result });
        }
      }
      return retained;
    });
    return Effect.scoped(
      Effect.gen(function* () {
        const initial = yield* store.read;
        const names = [...new Set(input.names)];
        const paths = yield* store.locations;
        const selected: Array<{ readonly name: SkillName; readonly registration: Registration }> =
          [];
        for (const requested of names) {
          const { name, registration } = yield* requireRegistration(initial, requested);
          if (input.discardLocalChanges === true && registration.kind !== "git") {
            return yield* RegistryInputError.make({
              reason:
                "--discard-local-changes requires explicitly named managed Git registrations; live development sources are never discarded.",
            });
          }
          selected.push({ name, registration });
        }
        if (selected.length === 0) {
          return [];
        }
        const report = yield* (yield* BatchProgress)(names);
        const prepared: Array<PreparedUpdate & { readonly needsUpdate: boolean }> = [];
        const stage = (entry: PreparedUpdate) => {
          const needsUpdate =
            !Equal.equals(entry.previous, entry.registration) ||
            (entry.previous.kind === "git" &&
              !sameDigest(entry.observedDigest, entry.previous.digest));
          prepared.push({ ...entry, needsUpdate });
          return report(entry.name, needsUpdate ? "Queued" : "Unchanged");
        };
        for (const { name, registration } of selected) {
          yield* report(name, "Checking");
          const owned = yield* registry.ownedReference(name, registration);
          const observedDigest = yield* toolbox.digest(owned.destination);
          if (
            registration.kind === "git" &&
            input.discardLocalChanges !== true &&
            !sameDigest(observedDigest, registration.digest)
          ) {
            return yield* RegistryError.make({
              path: owned.destination,
              reason:
                "Managed Git content has local changes. Back them up and use an explicitly named registry update --discard-local-changes only to replace this managed materialization.",
            });
          }
          if (registration.kind === "git") {
            yield* report(name, "Fetching");
          }
          const acquired = yield* source.acquire(registration);
          if (registration.kind === "local") {
            yield* stage({
              name,
              previous: registration,
              registration: RegistrationSchema.make({
                ...registration,
                observedDigest: yield* toolbox.digest(acquired.root),
              }),
              owned,
              observedDigest,
              staged: undefined,
              stagedIdentity: undefined,
              previousIdentity: yield* evidence.inspect(owned.destination),
            });
          } else {
            if (acquired.origin.kind !== "git") {
              return yield* RegistryError.make({
                reason: `${name} source has no verified commit.`,
              });
            }
            const parent = path.join(paths.root, ".skills-staging", yield* secureRandom.uuidV4());
            yield* fs.makeDirectory(parent, { recursive: true, mode: 0o700 });
            stagingParents.set(parent, yield* evidence.inspect(parent));
            const captured = yield* toolbox.capture(acquired.root, parent);
            const capturedIdentity = yield* evidence.inspect(captured.path);
            captures.set(captured.path, {
              name,
              digest: captured.digest,
              identity: capturedIdentity,
            });
            yield* registry.adaptName(captured.path, registration.skillName, name);
            const delivered = yield* toolbox.digest(captured.path);
            captures.set(captured.path, { name, digest: delivered, identity: capturedIdentity });
            yield* stage({
              name,
              previous: registration,
              registration: RegistrationSchema.make({
                ...registration,
                commit: acquired.origin.commit,
                sourceDigest: captured.digest,
                digest: delivered,
              }),
              owned,
              observedDigest,
              staged: captured.path,
              stagedIdentity: yield* evidence.inspect(captured.path),
              previousIdentity: yield* evidence.inspect(owned.destination),
            });
          }
        }
        const completed: Array<RegistryOutcome> = [];
        const retained: Array<string> = [];
        let failed = "pre-publication validation";
        return yield* store
          .withWriter(
            Option.map(initial, (state) => state.generation),
            (current, publish) =>
              Effect.gen(function* () {
                // Validate the complete selection again before publishing its first entry.
                for (const entry of prepared) {
                  const actual = yield* registry.ownedReference(entry.name, entry.previous);
                  if (
                    actual.identity.dev !== entry.owned.identity.dev ||
                    actual.identity.ino !== entry.owned.identity.ino ||
                    actual.destination !== entry.owned.destination ||
                    !sameDigest(yield* toolbox.digest(actual.destination), entry.observedDigest)
                  ) {
                    return yield* RegistryError.make({
                      path: actual.reference,
                      reason: `${entry.name} changed while preparing update; retry before publication.`,
                    });
                  }
                  if (entry.registration.kind === "local") {
                    const acquired = yield* source.acquire(entry.registration);
                    if (
                      !sameDigest(
                        yield* toolbox.digest(acquired.root),
                        entry.registration.observedDigest,
                      )
                    ) {
                      return yield* RegistryError.make({
                        path: acquired.root,
                        reason: `${entry.name} source changed during update preparation; retry.`,
                      });
                    }
                  } else if (
                    entry.staged !== undefined &&
                    !sameDigest(yield* toolbox.digest(entry.staged), entry.registration.digest)
                  ) {
                    return yield* RegistryError.make({
                      path: entry.staged,
                      reason: "Prepared publication changed before use.",
                    });
                  }
                }
                let state = current;
                for (const entry of prepared) {
                  failed = entry.name;
                  const counts = usageCounts(state, entry.name);
                  if (!entry.needsUpdate) {
                    const retainedStaging: Array<{
                      readonly path: string;
                      readonly reason: string;
                    }> = [];
                    if (entry.staged !== undefined && entry.stagedIdentity !== undefined) {
                      const staged = entry.staged;
                      const identity = entry.stagedIdentity;
                      const cleaned = yield* Effect.gen(function* () {
                        if (
                          !sameDigest(
                            yield* toolbox.digest(staged),
                            entry.registration.kind === "git"
                              ? entry.registration.digest
                              : entry.registration.observedDigest,
                          )
                        ) {
                          return yield* RegistryError.make({
                            path: staged,
                            reason: "Staged content changed; cleanup refused.",
                          });
                        }
                        yield* writes.removeDirectory(staged, identity);
                        yield* writes.removeEmptyDirectory(path.dirname(staged));
                      }).pipe(
                        Effect.match({
                          onSuccess: () => undefined,
                          onFailure: String,
                        }),
                      );
                      if (cleaned !== undefined) {
                        retainedStaging.push({ path: staged, reason: cleaned });
                      }
                    }
                    completed.push({
                      name: entry.name,
                      status: "unchanged",
                      ...counts,
                      retained: retainedStaging,
                    });
                    continue;
                  }
                  yield* report(entry.name, "Applying");
                  const previousRetained: Array<{
                    readonly path: string;
                    readonly reason: string;
                  }> = [];
                  yield* publish((save) =>
                    Effect.gen(function* () {
                      if (entry.registration.kind === "git") {
                        if (entry.staged === undefined) {
                          return yield* RegistryError.make({
                            reason: `${entry.name} has no staged publication.`,
                          });
                        }
                        const parent = path.join(
                          paths.revisions,
                          entry.registration.registrationId,
                        );
                        yield* fs.makeDirectory(parent, { recursive: true, mode: 0o700 });
                        const revision = path.join(parent, path.basename(entry.staged));
                        yield* fs.rename(entry.staged, revision);
                        retained.push(entry.owned.destination, revision);
                        previousRetained.push({
                          path: entry.owned.destination,
                          reason: "Prior revision retained pending verification.",
                        });
                        yield* writes.publishLink(entry.owned.reference, revision);
                      }
                      state = yield* save({
                        ...state,
                        entries: { ...state.entries, [entry.name]: entry.registration },
                      });
                      yield* registry.verifyReference(entry.name, entry.registration);
                      if (entry.registration.kind === "git" && entry.previous.kind === "git") {
                        const cleaned = yield* cleanupRevision(
                          entry.owned.destination,
                          entry.previousIdentity,
                          entry.previous.digest,
                          state,
                        );
                        if (cleaned === undefined) {
                          previousRetained.length = 0;
                        } else {
                          previousRetained[0] = { path: entry.owned.destination, reason: cleaned };
                        }
                        if (entry.staged !== undefined) {
                          yield* writes.removeEmptyDirectory(path.dirname(entry.staged)).pipe(
                            Effect.catch((error) =>
                              Effect.sync(() => {
                                previousRetained.push({
                                  path: path.dirname(entry.staged ?? ""),
                                  reason: String(error),
                                });
                              }),
                            ),
                          );
                        }
                      }
                    }),
                  );
                  yield* report(
                    entry.name,
                    entry.registration.kind === "local" ? "Observed" : "Changed",
                  );
                  completed.push({
                    name: entry.name,
                    status: entry.registration.kind === "local" ? "observed" : "updated",
                    ...counts,
                    retained: previousRetained,
                  });
                }
                return completed;
              }),
          )
          .pipe(
            Effect.catch((error) =>
              Effect.gen(function* () {
                const unchanged: Array<string> = [];
                const priorRetained: Array<string> = [];
                const observed = yield* store.read.pipe(
                  Effect.match({
                    onSuccess: (state) => state,
                    onFailure: () => Option.none<CentralState>(),
                  }),
                );
                for (const entry of prepared) {
                  if (completed.some((outcome) => outcome.name === entry.name)) {
                    continue;
                  }
                  const verified = yield* Effect.gen(function* () {
                    if (
                      Option.isNone(observed) ||
                      !Equal.equals(
                        Option.getOrUndefined(Records.get(observed.value.entries, entry.name)),
                        entry.previous,
                      )
                    ) {
                      return false;
                    }
                    const actual = yield* registry.ownedReference(entry.name, entry.previous);
                    return (
                      actual.destination === entry.owned.destination &&
                      sameDigest(yield* toolbox.digest(actual.destination), entry.observedDigest)
                    );
                  }).pipe(Effect.match({ onSuccess: (value) => value, onFailure: () => false }));
                  if (verified) {
                    unchanged.push(entry.name);
                  }
                  if (entry.previous.kind === "git") {
                    const previous = entry.previous;
                    const retainedVerified = yield* toolbox.digest(entry.owned.destination).pipe(
                      Effect.match({
                        onSuccess: (digest) => sameDigest(digest, previous.digest),
                        onFailure: () => false,
                      }),
                    );
                    if (retainedVerified) {
                      priorRetained.push(`${entry.name}: ${entry.owned.destination}`);
                    }
                  }
                }
                return yield* RegistryError.make({
                  path: paths.state,
                  reason: `${String(error)} Completed: ${completed.map((entry) => `${entry.name} (${entry.status})`).join(", ") || "none"}. Failed: ${failed}; later selected work was not completed. Verified unchanged: ${unchanged.join(", ") || "none"}. Verified prior bytes retained: ${priorRetained.join(", ") || "none"}. Manual recovery is required where publication/authority is uncertain. ${manualRecovery([paths.state, ...prepared.map((entry) => entry.owned.reference), ...retained])}`,
                });
              }),
            ),
          );
      }),
    ).pipe(
      Effect.matchEffect({
        onSuccess: (outcomes) =>
          cleanupPreparation.pipe(
            Effect.map((retained) =>
              outcomes.map((outcome, index) =>
                index === outcomes.length - 1
                  ? { ...outcome, retained: [...outcome.retained, ...retained] }
                  : outcome,
              ),
            ),
          ),
        onFailure: (error) =>
          cleanupPreparation.pipe(
            Effect.flatMap((retained) =>
              retained.length === 0
                ? Effect.fail(error)
                : Effect.fail(
                    RegistryError.make({
                      reason: `${String(error)} Private staging retained: ${retained.map((entry) => `${entry.path} (${entry.reason})`).join(", ")}. ${manualRecovery(retained.map((entry) => entry.path))}`,
                    }),
                  ),
            ),
          ),
      }),
    );
  };

  const unregister = (names: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      const initial = yield* store.read;
      const paths = yield* store.locations;
      const prepared: Array<{
        readonly name: SkillName;
        readonly registration: Registration | undefined;
        readonly owned: OwnedReference | undefined;
        readonly revisionIdentity: Option.Option<PathIdentity>;
      }> = [];
      const selection = [...new Set(names)];
      const report = yield* (yield* BatchProgress)(selection);
      for (const requested of selection) {
        yield* report(requested, "Checking");
        const name = yield* Schema.decodeEffect(SkillNameSchema)(requested).pipe(
          Effect.mapError(() =>
            RegistryInputError.make({ reason: `Invalid registered name ${requested}.` }),
          ),
        );
        const registration = Option.isSome(initial)
          ? Option.getOrUndefined(Records.get(initial.value.entries, name))
          : undefined;
        const location = path.join(paths.entries, name);
        const actual = yield* evidence.optional(location);
        if (registration === undefined) {
          if (Option.isSome(actual)) {
            return yield* RegistryError.make({
              path: location,
              reason: "Unregistered path remains unmanaged; unregister cannot delete it.",
            });
          }
          prepared.push({ name, registration, owned: undefined, revisionIdentity: Option.none() });
          yield* report(name, "Unchanged");
          continue;
        }
        const owned = Option.isSome(actual)
          ? yield* registry.ownedReference(name, registration)
          : undefined;
        if (
          owned !== undefined &&
          registration.kind === "git" &&
          Option.isSome(yield* evidence.optional(owned.destination))
        ) {
          yield* registry.verifyReference(name, registration);
        }
        prepared.push({
          name,
          registration,
          owned,
          revisionIdentity:
            owned === undefined || registration.kind !== "git"
              ? Option.none()
              : yield* evidence.optional(owned.destination),
        });
        yield* report(name, "Queued");
      }
      if (prepared.length === 0) {
        return [];
      }
      const verifyLinks = Effect.fnUntraced(function* (
        state: CentralState,
        name: SkillName,
        registration: Registration,
      ) {
        const reconciled: Array<TargetId> = [];
        for (const [targetId, target] of Records.toEntries(state.targets)) {
          const usage = Option.getOrUndefined(Records.get(target.skills, name));
          if (usage?.mode !== "link") {
            continue;
          }
          const status = yield* targets
            .verifyKnownLink({
              targetId,
              targetPath: target.path,
              name,
              registryId: state.registryId,
              registrationId: registration.registrationId,
              reference: path.join(paths.entries, name),
            })
            .pipe(
              Effect.mapError((error) =>
                RegistryError.make({
                  path: error.path,
                  reason: `${error.reason} Uncertain link usage blocks unregistering.`,
                }),
              ),
            );
          if (status === "active") {
            return yield* RegistryError.make({
              path: target.path,
              reason: `${name} has an active managed link here. Remove the activation first. Unregister never breaks known links.`,
            });
          }
          reconciled.push(targetId);
        }
        return reconciled;
      });
      if (Option.isSome(initial)) {
        for (const entry of prepared) {
          if (entry.registration !== undefined) {
            yield* verifyLinks(initial.value, entry.name, entry.registration);
          }
        }
      }
      const completed: Array<RegistryOutcome> = [];
      let failed = "pre-publication validation";
      return yield* store
        .withWriter(
          Option.map(initial, (state) => state.generation),
          (current, publish) =>
            Effect.gen(function* () {
              const reconciled = new Map<SkillName, ReadonlyArray<TargetId>>();
              for (const entry of prepared) {
                const actual = yield* evidence.optional(path.join(paths.entries, entry.name));
                if (entry.owned === undefined) {
                  if (Option.isSome(actual)) {
                    return yield* RegistryError.make({
                      path: path.join(paths.entries, entry.name),
                      reason: "Destination appeared during unregister preparation.",
                    });
                  }
                } else if (entry.registration !== undefined) {
                  const owned = yield* registry.ownedReference(entry.name, entry.registration);
                  if (
                    owned.identity.dev !== entry.owned.identity.dev ||
                    owned.identity.ino !== entry.owned.identity.ino ||
                    owned.destination !== entry.owned.destination
                  ) {
                    return yield* RegistryError.make({
                      path: owned.reference,
                      reason: "Registry reference changed during unregister preparation.",
                    });
                  }
                  if (
                    entry.registration.kind === "git" &&
                    Option.isSome(yield* evidence.optional(owned.destination))
                  ) {
                    yield* registry.verifyReference(entry.name, entry.registration);
                  }
                }
                if (entry.registration !== undefined) {
                  reconciled.set(
                    entry.name,
                    yield* verifyLinks(current, entry.name, entry.registration),
                  );
                }
              }
              let state = current;
              for (const entry of prepared) {
                failed = entry.name;
                if (entry.registration === undefined) {
                  completed.push({
                    name: entry.name,
                    status: "absent",
                    knownLinks: 0,
                    knownCopies: 0,
                    retained: [],
                  });
                  continue;
                }
                yield* report(entry.name, "Applying");
                const counts = usageCounts(state, entry.name);
                const registration = entry.registration;
                const retainedMaterial: Array<{ readonly path: string; readonly reason: string }> =
                  [];
                yield* publish((save) =>
                  Effect.gen(function* () {
                    if (entry.owned !== undefined) {
                      yield* fs.remove(entry.owned.reference);
                    }
                    const entries = { ...state.entries };
                    delete entries[entry.name];
                    const nextTargets = { ...state.targets };
                    for (const targetId of reconciled.get(entry.name) ?? []) {
                      const target = nextTargets[targetId];
                      if (target === undefined) {
                        continue;
                      }
                      const skills = { ...target.skills };
                      delete skills[entry.name];
                      nextTargets[targetId] = { ...target, skills };
                    }
                    state = yield* save({ ...state, entries, targets: nextTargets });
                    if (
                      Option.isSome(yield* evidence.optional(path.join(paths.entries, entry.name)))
                    ) {
                      return yield* RegistryError.make({
                        reason: `${entry.name} path unexpectedly exists after unregister.`,
                      });
                    }
                    if (
                      registration.kind === "git" &&
                      entry.owned !== undefined &&
                      Option.isSome(entry.revisionIdentity)
                    ) {
                      const result = yield* cleanupRevision(
                        entry.owned.destination,
                        entry.revisionIdentity.value,
                        registration.digest,
                        state,
                      );
                      if (result !== undefined) {
                        retainedMaterial.push({ path: entry.owned.destination, reason: result });
                      }
                      const parent = path.dirname(entry.owned.destination);
                      const remaining = yield* fs.readDirectory(parent).pipe(
                        Effect.match({
                          onSuccess: (names) => names,
                          onFailure: (error) => [String(error)],
                        }),
                      );
                      if (remaining.length > 0) {
                        retainedMaterial.push({
                          path: parent,
                          reason:
                            "Older or uncertain private revisions remain; no automatic garbage collection.",
                        });
                      } else {
                        yield* writes.removeEmptyDirectory(parent).pipe(
                          Effect.catch((error) =>
                            Effect.sync(() => {
                              retainedMaterial.push({ path: parent, reason: String(error) });
                            }),
                          ),
                        );
                      }
                    }
                    if (
                      registration.kind === "git" &&
                      (entry.owned === undefined || Option.isNone(entry.revisionIdentity))
                    ) {
                      const parent = path.join(paths.revisions, registration.registrationId);
                      if (Option.isSome(yield* evidence.optional(parent))) {
                        retainedMaterial.push({
                          path: parent,
                          reason:
                            "Published content is missing; private revisions have uncertain reference evidence and remain retained for inspection.",
                        });
                      }
                    }
                  }),
                );
                yield* report(entry.name, "Changed");
                completed.push({
                  name: entry.name,
                  status: "unregistered",
                  ...counts,
                  retained: retainedMaterial,
                });
              }
              return completed;
            }),
        )
        .pipe(
          Effect.mapError((error) =>
            RegistryError.make({
              path: paths.state,
              reason: `${String(error)} Completed: ${completed.map((entry) => `${entry.name} (${entry.status})`).join(", ") || "none"}. Failed: ${failed}; later work was not completed. ${manualRecovery([paths.state, ...prepared.map((entry) => path.join(paths.entries, entry.name)), ...prepared.flatMap((entry) => (entry.registration?.kind === "git" && entry.owned !== undefined ? [entry.owned.destination] : []))])}`,
            }),
          ),
        );
    });
  return { list, update, unregister };
});

export class RegistryMaintenance extends Context.Service<
  RegistryMaintenance,
  Effect.Success<typeof makeRegistryMaintenance>
>()("@urban/dotai-core/internal/registry/RegistryMaintenance") {
  static readonly layer = Layer.effect(RegistryMaintenance, makeRegistryMaintenance);
}
