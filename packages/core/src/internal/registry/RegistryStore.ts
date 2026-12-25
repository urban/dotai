import { SecureRandom } from "effect/crypto";
import {
  Record as Records,
  Clock,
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
import { CoreConfig } from "../../CoreConfig.js";
import { SafeWrites } from "../filesystem/SafeWrites.js";

import {
  CentralStateSchema,
  RegistryIdSchema,
  RegistryGenerationSchema,
  StoredCentralStateSchema,
  registrationOrigins,
  sameOrigin,
} from "./RegistryState.js";
import { manualRecovery, RegistryError } from "./RegistryError.js";

type CanonicalPath = import("../source/SkillSnapshot.js").CanonicalPath;
type CentralState = import("./RegistryState.js").CentralState;
type PlatformError = import("effect/PlatformError").PlatformError;
type ToolboxError = import("../toolbox/Toolbox.js").ToolboxError;
type MissingHomeDirectoryError = import("../../CoreConfig.js").MissingHomeDirectoryError;
type SafeWriteError = import("../filesystem/SafeWrites.js").SafeWriteError;
export interface RegistryLocations {
  readonly root: string;
  readonly entries: string;
  readonly revisions: string;
  readonly state: string;
  readonly lock: string;
}
type StoreError =
  | PlatformError
  | ToolboxError
  | RegistryError
  | MissingHomeDirectoryError
  | SafeWriteError;

export const validateCentralState = Effect.fnUntraced(function* (state: CentralState) {
  const names = Records.toEntries(state.entries);
  for (const [name, entry] of names) {
    if (entry.kind === "local" && name !== entry.skillName) {
      return yield* RegistryError.make({
        reason: `Live registration ${name} does not match original name ${entry.skillName}.`,
      });
    }
    if (
      names.some(
        ([otherName, other]) =>
          otherName !== name &&
          (other.registrationId === entry.registrationId ||
            registrationOrigins(other).some((origin) =>
              registrationOrigins(entry).some((candidate) => sameOrigin(origin, candidate)),
            )),
      )
    ) {
      return yield* RegistryError.make({
        reason: `Duplicate registration identity or ID for ${name}.`,
      });
    }
    const origins = registrationOrigins(entry);
    if (
      origins.some(
        (origin, index) =>
          origin.skillName !== entry.skillName ||
          origins.slice(0, index).some((previous) => sameOrigin(previous, origin)),
      )
    ) {
      return yield* RegistryError.make({ reason: `Invalid relocation history for ${name}.` });
    }
    if (entry.kind === "git" && URL.canParse(entry.url)) {
      const url = new URL(entry.url);
      if (url.password.length > 0 || (url.username.length > 0 && url.protocol !== "ssh:")) {
        return yield* RegistryError.make({
          reason: `Credentials are forbidden in persisted source URL for ${name}.`,
        });
      }
    }
  }
  const targetPaths = new Set<CanonicalPath>();
  for (const target of Object.values(state.targets)) {
    if (targetPaths.has(target.path)) {
      return yield* RegistryError.make({ reason: `Duplicate target location ${target.path}.` });
    }
    targetPaths.add(target.path);
    for (const [name, usage] of Records.toEntries(target.skills)) {
      if (
        usage.mode === "link" &&
        Option.getOrUndefined(Records.get(state.entries, name))?.registrationId !==
          usage.registrationId
      ) {
        return yield* RegistryError.make({
          reason: `Linked usage for ${name} has missing or mismatched registration. Inspect ${target.path}.`,
        });
      }
    }
  }
  return state;
});

export class RegistryStore extends Context.Service<
  RegistryStore,
  {
    readonly locations: Effect.Effect<RegistryLocations, MissingHomeDirectoryError | PlatformError>;
    readonly read: Effect.Effect<Option.Option<CentralState>, StoreError>;
    readonly save: (state: CentralState) => Effect.Effect<CentralState, StoreError>;
    readonly withWriter: <A, E, R>(
      expected: Option.Option<CentralState["generation"]>,
      operation: (current: CentralState) => Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E | StoreError, R>;
  }
>()("@urban/dotai-core/internal/registry/RegistryStore") {
  static readonly layer = Layer.effect(
    RegistryStore,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const evidence = yield* PathEvidence;
      const optionalPathIdentity = (location: string) =>
        evidence
          .optional(location)
          .pipe(
            Effect.mapError((error) =>
              RegistryError.make({ path: location, reason: String(error) }),
            ),
          );
      const path = yield* Path.Path;
      const secureRandom = yield* SecureRandom.SecureRandom;
      const runtime = yield* CoreConfig;
      const writes = yield* SafeWrites;
      const locations = runtime.getDirectories.pipe(
        Effect.flatMap(
          Effect.fnUntraced(function* ({ homeDirectory }) {
            const root = path.join(yield* fs.realPath(homeDirectory), ".dotai");
            return {
              root,
              entries: path.join(root, "skills"),
              revisions: path.join(root, "skill-revisions"),
              state: path.join(root, "skills-state.json"),
              lock: path.join(root, ".skills-writer-lock"),
            };
          }),
        ),
      );
      const read = Effect.gen(function* () {
        const paths = yield* locations;
        const evidence = yield* optionalPathIdentity(paths.state);
        if (Option.isNone(evidence)) {
          for (const directory of [paths.entries, paths.revisions]) {
            const existing = yield* optionalPathIdentity(directory);
            if (
              Option.isSome(existing) &&
              (!existing.value.isDirectory() || (yield* fs.readDirectory(directory)).length > 0)
            ) {
              return yield* RegistryError.make({
                path: directory,
                reason: `Central authority is missing alongside managed registry content. ${manualRecovery([paths.state, directory])}`,
              });
            }
          }
          return Option.none<CentralState>();
        }
        if (!evidence.value.isFile()) {
          return yield* RegistryError.make({
            path: paths.state,
            reason: "Central state must be a regular file, never a link or directory.",
          });
        }
        const state = yield* Schema.decodeEffect(Schema.fromJsonString(StoredCentralStateSchema), {
          onExcessProperty: "error",
        })(yield* fs.readFileString(paths.state)).pipe(
          Effect.mapError((error) =>
            RegistryError.make({
              path: paths.state,
              reason: `Invalid/unsupported central state; preserve it and inspect before retrying. ${error.message}`,
            }),
          ),
        );
        const current = CentralStateSchema.make({
          ...state,
          version: 2,
          entries:
            state.version === 2
              ? state.entries
              : Records.fromEntries(
                  Records.toEntries(state.entries).map(([name, entry]) => [
                    name,
                    entry.kind === "local" ? { ...entry, previousOrigins: [] } : entry,
                  ]),
                ),
        });
        return Option.some(yield* validateCentralState(current));
      });
      const save = Effect.fn("RegistryStore.save")(function* (state: CentralState) {
        const paths = yield* locations;
        const next = CentralStateSchema.make({
          ...state,
          generation: RegistryGenerationSchema.make(yield* secureRandom.uuidV4()),
          entries: Records.fromEntries(
            Records.toEntries(state.entries).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
          ),
          targets: Records.fromEntries(
            Records.toEntries(state.targets)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([id, target]) => [
                id,
                {
                  ...target,
                  skills: Records.fromEntries(
                    Records.toEntries(target.skills).sort(([a], [b]) =>
                      a < b ? -1 : a > b ? 1 : 0,
                    ),
                  ),
                },
              ]),
          ),
        });
        yield* validateCentralState(next);
        const encoded = yield* Schema.encodeEffect(
          Schema.fromJsonString(CentralStateSchema, { space: 2 }),
        )(next).pipe(
          Effect.mapError((error) =>
            RegistryError.make({ path: paths.state, reason: error.message }),
          ),
        );
        yield* writes.replaceFile(paths.state, `${encoded}\n`);
        const observed = yield* read;
        if (Option.isNone(observed) || !Equal.equals(observed.value, next)) {
          return yield* RegistryError.make({
            path: paths.state,
            reason: `Central save could not be verified. ${manualRecovery([paths.state])}`,
          });
        }
        return next;
      });
      const withWriter = <A, E, R>(
        expected: Option.Option<CentralState["generation"]>,
        operation: (current: CentralState) => Effect.Effect<A, E, R>,
      ): Effect.Effect<A, E | StoreError, R> =>
        Effect.scoped(
          Effect.gen(function* () {
            const paths = yield* locations;
            yield* fs.makeDirectory(paths.root, { recursive: true, mode: 0o700 });
            const token = yield* secureRandom.uuidV4();
            const ownerPath = path.join(paths.lock, "owner");
            const started = yield* Clock.currentTimeMillis;
            while (true) {
              const created = yield* fs.makeDirectory(paths.lock, { mode: 0o700 }).pipe(
                Effect.as(true),
                Effect.catchIf(
                  (error) => error.reason._tag === "AlreadyExists",
                  () => Effect.succeed(false),
                ),
              );
              if (created) {
                break;
              }
              if ((yield* Clock.currentTimeMillis) - started >= 5000) {
                return yield* RegistryError.make({
                  path: paths.lock,
                  reason: `Writer lock remained occupied for five seconds; no changes made. Never automatically break a stale-looking lock. ${manualRecovery([paths.lock])}`,
                });
              }
              yield* Effect.sleep("50 millis");
            }
            const acquiredIdentity = yield* evidence.inspect(paths.lock).pipe(
              Effect.mapError((error) =>
                RegistryError.make({
                  path: paths.lock,
                  reason: `${String(error)} ${manualRecovery([paths.lock])}`,
                }),
              ),
            );
            yield* fs.writeFileString(ownerPath, token, { flag: "wx", mode: 0o600 }).pipe(
              Effect.mapError((error) =>
                RegistryError.make({
                  path: paths.lock,
                  reason: `Cannot record lock ownership: ${String(error)}. Lock retained. ${manualRecovery([paths.lock])}`,
                }),
              ),
            );
            yield* Effect.addFinalizer(() =>
              Effect.gen(function* () {
                const identity = yield* optionalPathIdentity(paths.lock);
                const owner = yield* optionalPathIdentity(ownerPath);
                if (
                  Option.isNone(identity) ||
                  !identity.value.isDirectory() ||
                  identity.value.dev !== acquiredIdentity.dev ||
                  identity.value.ino !== acquiredIdentity.ino ||
                  Option.isNone(owner) ||
                  !owner.value.isFile() ||
                  (yield* fs.readFileString(ownerPath)) !== token
                ) {
                  return yield* RegistryError.make({
                    path: paths.lock,
                    reason: `Cannot establish lock ownership; retained lock. ${manualRecovery([paths.lock])}`,
                  });
                }
                const contents = yield* fs.readDirectory(paths.lock);
                if (contents.length !== 1 || contents[0] !== "owner") {
                  return yield* RegistryError.make({
                    path: paths.lock,
                    reason: `Unexpected lock contents; retained lock. ${manualRecovery([paths.lock])}`,
                  });
                }
                yield* fs.remove(ownerPath);
                yield* writes.removeEmptyDirectory(paths.lock);
              }).pipe(Effect.orDie),
            );
            const currentOption = yield* read;
            if (
              currentOption.pipe(
                Option.map((state) => state.generation),
                Option.getOrUndefined,
              ) !== Option.getOrUndefined(expected)
            ) {
              return yield* RegistryError.make({
                path: paths.state,
                reason:
                  "Registry changed while preparing this operation. No publication performed; retry against current state.",
              });
            }
            if (Option.isSome(currentOption)) {
              return yield* operation(currentOption.value);
            }
            const existing = yield* optionalPathIdentity(paths.entries);
            if (
              Option.isSome(existing) &&
              (!existing.value.isDirectory() || (yield* fs.readDirectory(paths.entries)).length > 0)
            ) {
              return yield* RegistryError.make({
                path: paths.entries,
                reason:
                  "Missing central authority alongside existing registry content. Preserve content and reconcile manually.",
              });
            }
            const current = CentralStateSchema.make({
              version: 2,
              registryId: RegistryIdSchema.make(yield* secureRandom.uuidV4()),
              generation: RegistryGenerationSchema.make(yield* secureRandom.uuidV4()),
              entries: {},
              targets: {},
            });
            return yield* operation(current);
          }),
        );
      return RegistryStore.of({ locations, read, save, withWriter });
    }),
  );
}
