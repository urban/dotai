import { SecureRandom } from "effect/crypto";
import { BatchProgress } from "../../CoreConfig.js";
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
import { SafeWrites } from "../filesystem/SafeWrites.js";
import { sameDigest, Toolbox } from "../toolbox/Toolbox.js";
import { RegistryStore } from "./RegistryStore.js";
import { RegistrySource, validateIndependentManifest } from "./RegistrySource.js";
import {
  RegistryError,
  RegistryInputError,
  manualRecovery,
  registryFailureReason,
} from "./RegistryError.js";
import {
  originOf,
  matchesRegistrationOrigin,
  RegistrationIdSchema,
  RegistrationSchema,
  sameOrigin,
  SkillNameSchema,
  snapshotOf,
} from "./RegistryState.js";

type SkillName = typeof SkillNameSchema.Type;
type Registration = import("./RegistryState.js").Registration;
type CentralState = import("./RegistryState.js").CentralState;
type RegistrationChoicesInput = import("../../Registry.js").RegistrationChoicesInput;
type RegistrationAvailability = import("../../Registry.js").RegistrationAvailability;
type SkillSnapshot = import("./RegistryState.js").SkillSnapshot;
type SourceSkill = import("./RegistrySource.js").SourceSkill;
type ToolboxDigest = import("../toolbox/Toolbox.js").ToolboxDigest;

export interface RegisteredSkill {
  readonly name: SkillName;
  readonly registrationId: Registration["registrationId"];
  readonly backing: "local" | "git";
  readonly description: string;
  readonly internal: boolean;
  readonly category: string;
  readonly draft: boolean;
  readonly snapshot: SkillSnapshot;
}
export type RegistrationInput = import("../../Registry.js").RegistrationInput;
export type RegisteredSkillStatus =
  | { readonly state: "available"; readonly skill: RegisteredSkill }
  | {
      readonly state: "unavailable";
      readonly name: SkillName;
      readonly backing: "local" | "git";
      readonly origin: import("./RegistryState.js").SkillOrigin;
      readonly reason: string;
    };

const registeredView = (
  name: SkillName,
  registration: Registration,
  manifest: SourceSkill["manifest"],
  digest: ToolboxDigest,
): RegisteredSkill => {
  const segments = registration.skillPath.split("/");
  return {
    name,
    registrationId: registration.registrationId,
    backing: registration.kind,
    description: manifest.description,
    internal: manifest.metadata.internal,
    category: segments.length > 2 ? (segments.at(-2) ?? "uncategorized") : "uncategorized",
    draft: segments.includes("in-progress"),
    snapshot: snapshotOf(registration, digest),
  };
};
const makeRegistry = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const evidence = yield* PathEvidence;
  const optionalPathIdentity = (location: string) =>
    evidence
      .optional(location)
      .pipe(
        Effect.mapError((error) => RegistryError.make({ path: location, reason: String(error) })),
      );
  const path = yield* Path.Path;
  const secureRandom = yield* SecureRandom.SecureRandom;
  const store = yield* RegistryStore;
  const source = yield* RegistrySource;
  const toolbox = yield* Toolbox;
  const writes = yield* SafeWrites;

  const ownedReference = Effect.fnUntraced(function* (name: SkillName, registration: Registration) {
    const paths = yield* store.locations;
    const reference = path.join(paths.entries, name);
    if ((yield* fs.realPath(paths.entries)) !== paths.entries) {
      return yield* RegistryError.make({
        path: paths.entries,
        reason: "Registry storage must not traverse a symlink.",
      });
    }
    const evidence = yield* optionalPathIdentity(reference);
    if (Option.isNone(evidence) || !evidence.value.isSymbolicLink()) {
      return yield* RegistryError.make({
        path: reference,
        reason:
          "Registry reference is missing, replaced, or unowned. Preserve it and inspect ownership before retrying.",
      });
    }
    const destination = yield* fs.readLink(reference);
    if (registration.kind === "local") {
      const expected = path.join(registration.path, registration.skillPath);
      if (destination !== expected) {
        return yield* RegistryError.make({
          path: reference,
          reason: `Live reference differs from recorded source ${expected}.`,
        });
      }
    } else {
      const prefix = path.join(paths.revisions, registration.registrationId);
      const actual = yield* optionalPathIdentity(destination);
      if (
        path.dirname(destination) !== prefix ||
        (Option.isSome(actual) &&
          (!actual.value.isDirectory() || (yield* fs.realPath(destination)) !== destination))
      ) {
        return yield* RegistryError.make({
          path: reference,
          reason: "Managed reference does not identify an owned private revision.",
        });
      }
    }
    return { reference, destination, identity: evidence.value };
  });
  const verifyReference = Effect.fnUntraced(function* (
    name: SkillName,
    registration: Registration,
  ) {
    const owned = yield* ownedReference(name, registration);
    if (registration.kind === "local") {
      if (
        (yield* fs.realPath(registration.path)) !== registration.path ||
        (yield* fs.realPath(owned.reference)) !==
          path.join(registration.path, registration.skillPath)
      ) {
        return yield* RegistryError.make({
          path: owned.reference,
          reason: "Live source identity changed; explicitly reconcile the source.",
        });
      }
    } else {
      if (!sameDigest(yield* toolbox.digest(owned.destination), registration.digest)) {
        return yield* RegistryError.make({
          path: owned.destination,
          reason:
            "Managed Git content has local changes. Inspect them; only an explicitly named registry update --discard-local-changes may replace them.",
        });
      }
    }
    const manifest = yield* source.readManifest(owned.reference, name);
    return { reference: owned.reference, manifest };
  });

  const inspect = Effect.fnUntraced(function* (name: SkillName) {
    const state = yield* store.read;
    const registration = Option.isSome(state)
      ? Option.getOrUndefined(Records.get(state.value.entries, name))
      : undefined;
    if (registration === undefined) {
      return yield* RegistryInputError.unknownRegistration(name);
    }
    const current = yield* verifyReference(name, registration);
    const digest = yield* toolbox.digest(current.reference);
    return registeredView(name, registration, current.manifest, digest);
  });
  const matchesSource = Effect.fnUntraced(function* (
    name: SkillName,
    recorded: import("./RegistryState.js").SkillOrigin,
  ) {
    const state = yield* store.read;
    const registration = Option.isSome(state)
      ? Option.getOrUndefined(Records.get(state.value.entries, name))
      : undefined;
    return registration !== undefined && matchesRegistrationOrigin(registration, recorded);
  });
  const status = Effect.fnUntraced(function* () {
    const state = yield* store.read;
    const entries: Array<RegisteredSkillStatus> = [];
    if (Option.isNone(state)) {
      return entries;
    }
    for (const [name, registration] of Records.toEntries(state.value.entries).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    )) {
      entries.push(
        yield* inspect(name).pipe(
          Effect.match({
            onSuccess: (skill): RegisteredSkillStatus => ({ state: "available", skill }),
            onFailure: (error): RegisteredSkillStatus => ({
              state: "unavailable",
              name,
              backing: registration.kind,
              origin: originOf(registration),
              reason: registryFailureReason(error),
            }),
          }),
        ),
      );
    }
    return entries;
  });
  const catalog = Effect.fnUntraced(function* () {
    return (yield* status()).flatMap((entry) => (entry.state === "available" ? [entry.skill] : []));
  });
  const capture = Effect.fnUntraced(function* (name: SkillName, stagingParent: string) {
    const state = yield* store.read;
    const registration = Option.isSome(state)
      ? Option.getOrUndefined(Records.get(state.value.entries, name))
      : undefined;
    if (registration === undefined) {
      return yield* RegistryInputError.unknownRegistration(name);
    }
    const current = yield* verifyReference(name, registration);
    const staged = yield* toolbox.capture(current.reference, stagingParent);
    yield* source.readManifest(staged.path, name);
    yield* verifyReference(name, registration);
    return {
      ...staged,
      skill: registeredView(name, registration, current.manifest, staged.digest),
    };
  });
  const reference = Effect.fnUntraced(function* (name: SkillName) {
    const state = yield* store.read;
    const registration = Option.isSome(state)
      ? Option.getOrUndefined(Records.get(state.value.entries, name))
      : undefined;
    if (registration === undefined) {
      return yield* RegistryInputError.unknownRegistration(name);
    }
    return (yield* verifyReference(name, registration)).reference;
  });
  const discover = (locator: string) =>
    Effect.scoped(source.discover(locator)).pipe(
      Effect.map((skills) =>
        skills.map(({ name, manifest, origin }) => ({ name, manifest, origin })),
      ),
    );

  const adaptName = Effect.fnUntraced(function* (
    root: string,
    original: SkillName,
    name: SkillName,
  ) {
    if (name === original) {
      return;
    }
    const manifestPath = path.join(root, "SKILL.md");
    const text = yield* fs.readFileString(manifestPath);
    const separator = text.startsWith("---\r\n") ? "\r\n" : "\n";
    const closing = text.indexOf(`${separator}---${separator}`, separator.length + 3);
    const frontmatter = text.slice(0, closing);
    const matches = [
      ...frontmatter.matchAll(/^(?:name|'name'|"name")[ \t]*:[^\r\n]*(?:\r?\n[ \t]+[^\r\n]*)*/gmu),
    ];
    const field = matches[0];
    if (closing < 0 || matches.length !== 1 || field === undefined) {
      return yield* RegistryError.make({
        path: manifestPath,
        reason:
          "Cannot safely adapt name while preserving unrelated YAML. Use a top-level name field or a distinct upstream skill name.",
      });
    }
    yield* fs.writeFileString(
      manifestPath,
      `${text.slice(0, field.index)}name: ${name}${text.slice(field.index + field[0].length)}`,
    );
    yield* source.readManifest(root, name);
  });
  const resolveRegistration = Effect.fnUntraced(function* (
    skill: SourceSkill,
    initial: Option.Option<CentralState>,
    renames: Readonly<Record<string, string>>,
  ) {
    const original = skill.name;
    yield* validateIndependentManifest(skill.root, skill.manifest);
    const sameIdentity = Option.isSome(initial)
      ? Records.toEntries(initial.value.entries).find(([, entry]) =>
          matchesRegistrationOrigin(entry, skill.origin),
        )
      : undefined;
    const requested =
      Option.getOrUndefined(Records.get(renames, original)) ?? sameIdentity?.[0] ?? original;
    const name = yield* Schema.decodeEffect(SkillNameSchema)(requested).pipe(
      Effect.mapError(() =>
        RegistryInputError.make({
          reason: `Invalid registered name ${requested}. Use at most 64 lowercase letters, digits and single hyphens.`,
        }),
      ),
    );
    if (skill.origin.kind === "local" && Object.hasOwn(renames, original)) {
      return yield* RegistryInputError.make({
        reason:
          "--rename is only supported for managed Git skills. Deliberately rename the live development source outside Dotai.",
      });
    }
    if (sameIdentity !== undefined && sameIdentity[0] !== name) {
      return yield* RegistryError.make({
        reason: `${original} is already registered as ${sameIdentity[0]}; a source identity has one name.`,
      });
    }
    const existing = Option.isSome(initial)
      ? Option.getOrUndefined(Records.get(initial.value.entries, name))
      : undefined;
    if (existing !== undefined && !sameOrigin(existing, skill.origin)) {
      return yield* RegistryError.make({
        reason: `Registered name ${name} belongs to a different source. Choose an explicit managed Git rename or a distinct upstream name.`,
      });
    }
    return { skill, name, existing };
  });
  const registrationChoices = (input: RegistrationChoicesInput) =>
    Effect.scoped(
      Effect.gen(function* () {
        const initial = yield* store.read;
        const discovered = yield* source.discover(input.source);
        return yield* Effect.forEach(discovered, (skill) =>
          resolveRegistration(skill, initial, input.renames ?? {}).pipe(
            Effect.tap(
              Effect.fnUntraced(function* (entry) {
                if (entry.existing !== undefined) {
                  yield* verifyReference(entry.name, entry.existing);
                } else {
                  const paths = yield* store.locations;
                  if (
                    Option.isSome(yield* optionalPathIdentity(path.join(paths.entries, entry.name)))
                  ) {
                    return yield* RegistryError.make({
                      reason: "Unmanaged destination collision; registration cannot overwrite it.",
                    });
                  }
                }
              }),
            ),
            Effect.match({
              onSuccess: () => ({
                skill,
                availability: {
                  state: "ready",
                } satisfies RegistrationAvailability,
              }),
              onFailure: (error) => ({
                skill,
                availability: {
                  state: "blocked",
                  reason:
                    error._tag === "RegistryError" || error._tag === "RegistryInputError"
                      ? error.reason
                      : "The existing registration could not be verified. Repair its source or ownership before registering it again.",
                } satisfies RegistrationAvailability,
              }),
            }),
          ),
        );
      }),
    );
  const register = (input: RegistrationInput) =>
    Effect.scoped(
      Effect.gen(function* () {
        const initial = yield* store.read;
        const discovered = yield* source.discover(input.source);
        const selected: Array<{
          readonly skill: SourceSkill;
          readonly name: SkillName;
          readonly existing: Registration | undefined;
        }> = [];
        const renames = input.renames ?? {};
        const names = [...new Set(input.names)];
        for (const original of Object.keys(renames)) {
          if (!names.includes(original)) {
            return yield* RegistryInputError.make({
              reason: `--rename ${original} must refer to a selected skill.`,
            });
          }
        }
        for (const original of names) {
          const skill = discovered.find((entry) => entry.name === original);
          if (skill === undefined) {
            return yield* RegistryInputError.make({
              reason: `Unknown source skill ${original}.`,
              missingFrom: "source",
            });
          }
          const entry = yield* resolveRegistration(skill, initial, renames);
          if (selected.some((selected) => selected.name === entry.name)) {
            return yield* RegistryInputError.make({
              reason: `Multiple selected source skills map to ${entry.name}.`,
            });
          }
          selected.push(entry);
        }
        if (selected.length === 0) {
          return [];
        }
        const paths = yield* store.locations;
        const prepared: Array<{
          readonly name: SkillName;
          readonly registration: Registration;
          readonly destination: string;
          readonly staged: string | undefined;
          readonly existing: Registration | undefined;
        }> = [];
        const report = yield* (yield* BatchProgress)(selected.map((entry) => entry.name));
        for (const entry of selected) {
          yield* report(entry.name, "Checking");
          if (entry.existing !== undefined) {
            yield* verifyReference(entry.name, entry.existing);
            yield* report(entry.name, "Unchanged");
            prepared.push({
              name: entry.name,
              registration: entry.existing,
              destination: path.join(paths.entries, entry.name),
              staged: undefined,
              existing: entry.existing,
            });
            continue;
          }
          yield* report(entry.name, "Preparing");
          const registrationId = RegistrationIdSchema.make(yield* secureRandom.uuidV4());
          const origin = entry.skill.origin;
          const digest = yield* toolbox.digest(entry.skill.root);
          if (origin.kind === "local") {
            prepared.push({
              name: entry.name,
              registration: RegistrationSchema.make({
                ...origin,
                registrationId,
                observedDigest: digest,
                previousOrigins: [],
              }),
              destination: path.join(paths.entries, entry.name),
              staged: undefined,
              existing: undefined,
            });
          } else {
            const parent = path.join(paths.root, ".skills-staging", registrationId);
            yield* fs.makeDirectory(parent, { recursive: true, mode: 0o700 });
            const staged = yield* toolbox.capture(entry.skill.root, parent);
            yield* adaptName(staged.path, entry.skill.name, entry.name);
            const delivered = yield* toolbox.digest(staged.path);
            prepared.push({
              name: entry.name,
              registration: RegistrationSchema.make({
                ...origin,
                registrationId,
                commit: origin.commit,
                sourceDigest: staged.digest,
                digest: delivered,
              }),
              destination: path.join(paths.entries, entry.name),
              staged: staged.path,
              existing: undefined,
            });
          }
          yield* report(entry.name, "Queued");
        }
        const completed: Array<{
          readonly name: SkillName;
          readonly status: "registered" | "unchanged";
        }> = [];
        return yield* store
          .withWriter(
            Option.map(initial, (state) => state.generation),
            (current, publish) =>
              Effect.gen(function* () {
                yield* fs.makeDirectory(paths.entries, { recursive: true, mode: 0o700 });
                if ((yield* fs.realPath(paths.entries)) !== paths.entries) {
                  return yield* RegistryError.make({
                    path: paths.entries,
                    reason: "Registry storage must not traverse a symlink.",
                  });
                }
                for (const entry of prepared) {
                  if (entry.existing !== undefined) {
                    yield* verifyReference(entry.name, entry.existing);
                  } else if (Option.isSome(yield* optionalPathIdentity(entry.destination))) {
                    return yield* RegistryError.make({
                      path: entry.destination,
                      reason: "Unmanaged destination collision; registration cannot overwrite it.",
                    });
                  }
                  const original = selected.find((item) => item.name === entry.name);
                  if (original !== undefined) {
                    yield* source.readManifest(original.skill.root, original.skill.name);
                    const latest = yield* toolbox.digest(original.skill.root);
                    const baseline =
                      entry.registration.kind === "local"
                        ? entry.registration.observedDigest
                        : entry.registration.sourceDigest;
                    if (entry.existing === undefined && !sameDigest(latest, baseline)) {
                      return yield* RegistryError.make({
                        reason: `${entry.name} changed while preparing registration; retry.`,
                      });
                    }
                  }
                }
                let state = current;
                for (const entry of prepared) {
                  if (entry.existing !== undefined) {
                    completed.push({ name: entry.name, status: "unchanged" });
                    continue;
                  }
                  yield* report(entry.name, "Applying");
                  yield* publish((save) =>
                    Effect.gen(function* () {
                      let target =
                        entry.registration.kind === "local"
                          ? path.join(entry.registration.path, entry.registration.skillPath)
                          : entry.staged;
                      if (target === undefined) {
                        return yield* RegistryError.make({
                          reason: "Managed publication has no staged content.",
                        });
                      }
                      if (entry.registration.kind === "git") {
                        const parent = path.join(
                          paths.revisions,
                          entry.registration.registrationId,
                        );
                        yield* fs.makeDirectory(parent, { recursive: true, mode: 0o700 });
                        const revision = path.join(parent, path.basename(target));
                        yield* fs.rename(target, revision);
                        target = revision;
                      }
                      yield* writes.publishLink(entry.destination, target);
                      state = yield* save({
                        ...state,
                        entries: { ...state.entries, [entry.name]: entry.registration },
                      });
                      yield* verifyReference(entry.name, entry.registration);
                    }),
                  );
                  yield* report(entry.name, "Changed");
                  completed.push({ name: entry.name, status: "registered" });
                }
                return completed;
              }),
          )
          .pipe(
            Effect.mapError((error) =>
              RegistryError.make({
                path: paths.state,
                reason: `${String(error)} Completed: ${completed.map((entry) => `${entry.name} (${entry.status})`).join(", ") || "none"}. Remaining work was not completed. ${manualRecovery([paths.state, ...prepared.map((entry) => entry.destination), ...prepared.flatMap((entry) => (entry.staged === undefined ? [] : [entry.staged, path.join(paths.revisions, entry.registration.registrationId, path.basename(entry.staged))]))])}`,
              }),
            ),
          );
      }),
    );
  return {
    discover,
    registrationChoices,
    matchesSource,
    register,
    catalog,
    status,
    inspect,
    capture,
    reference,
    ownedReference,
    verifyReference,
    adaptName,
  };
});

export class Registry extends Context.Service<Registry, Effect.Success<typeof makeRegistry>>()(
  "@urban/dotai-core/internal/registry/Registry",
) {
  static readonly layer = Layer.effect(Registry, makeRegistry);
}
