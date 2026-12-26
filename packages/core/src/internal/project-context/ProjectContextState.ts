import { Context, Effect, Equal, FileSystem, Layer, Option, Path } from "effect";
import { PathEvidence } from "../filesystem/PathEvidence.js";
import { SafeWrites } from "../filesystem/SafeWrites.js";
import { withWriterLock } from "../filesystem/WriterLock.js";
import { sameDigest, Toolbox } from "../toolbox/Toolbox.js";
import {
  ProjectContextApplicationError,
  ProjectContextPreflightError,
} from "../../ProjectContext.js";
import {
  decodeProjectContextRegistry,
  encodeProjectContextRegistry,
} from "./ProjectContextRegistry.js";
import { updateProjectContextRouting } from "./ProjectContextRouting.js";
import { resolveProjectContextTarget } from "./ProjectContextTarget.js";

type PathIdentity = import("../filesystem/PathEvidence.js").PathIdentity;
type ProjectContextTarget = import("./ProjectContextTarget.js").ProjectContextTarget;
type ProjectContextRegistry = import("./ProjectContextRegistry.js").ProjectContextRegistry;
type ProjectSkillRegistryEntry = import("./ProjectContextRegistry.js").ProjectSkillRegistryEntry;
type ToolboxDigest = import("../toolbox/Toolbox.js").ToolboxDigest;
export type ProjectContextLocalState =
  | {
      readonly state: "current";
      readonly entry: ProjectSkillRegistryEntry;
      readonly digest: ToolboxDigest;
      readonly identity: PathIdentity;
    }
  | {
      readonly state: "drifted";
      readonly entry: ProjectSkillRegistryEntry;
      readonly digest: ToolboxDigest;
      readonly identity: PathIdentity;
    }
  | { readonly state: "missing"; readonly entry: ProjectSkillRegistryEntry }
  | {
      readonly state: "invalid";
      readonly entry: ProjectSkillRegistryEntry;
      readonly reason: string;
    };
export interface ProjectContextStateSnapshot {
  readonly target: ProjectContextTarget;
  readonly identity: PathIdentity;
  readonly containers: ReadonlyArray<{ readonly path: string; readonly identity: PathIdentity }>;
  readonly registry: ProjectContextRegistry;
  readonly encoded: string | undefined;
  readonly routing: string;
  readonly local: ReadonlyArray<ProjectContextLocalState>;
  readonly unmanaged: ReadonlyArray<string>;
}
export type ProjectContextChange =
  | {
      readonly kind: "add" | "replace";
      readonly entry: ProjectSkillRegistryEntry;
      readonly staged: string;
    }
  | { readonly kind: "remove"; readonly entry: ProjectSkillRegistryEntry };
export class ProjectContextState extends Context.Service<
  ProjectContextState,
  {
    readonly read: (options: {
      readonly invocationWorkingDirectory: string;
      readonly requestedTarget?: string;
    }) => Effect.Effect<ProjectContextStateSnapshot, ProjectContextPreflightError>;
    readonly apply: (
      before: ProjectContextStateSnapshot,
      changes: ReadonlyArray<ProjectContextChange>,
    ) => Effect.Effect<ProjectContextRegistry, ProjectContextApplicationError>;
  }
>()("@urban/dotai-core/internal/project-context/ProjectContextState") {
  static readonly layer = Layer.effect(
    ProjectContextState,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const evidence = yield* PathEvidence;
      const toolbox = yield* Toolbox;
      const writes = yield* SafeWrites;
      const read = Effect.fnUntraced(
        function* (options: {
          readonly invocationWorkingDirectory: string;
          readonly requestedTarget?: string;
        }) {
          const lexicalTarget = resolveProjectContextTarget({ ...options, path });
          const root = yield* fs.realPath(lexicalTarget.rootPath).pipe(
            Effect.mapError((error) =>
              ProjectContextPreflightError.make({
                operation: "inspect target",
                path: lexicalTarget.rootPath,
                reason:
                  error.reason._tag === "NotFound"
                    ? "Project directory not found."
                    : "The project directory could not be read.",
              }),
            ),
          );
          const target = resolveProjectContextTarget({ invocationWorkingDirectory: root, path });
          const identity = yield* evidence.inspect(root);
          if (!identity.isDirectory()) {
            return yield* ProjectContextPreflightError.make({
              operation: "inspect target",
              path: root,
              reason: "Expected an existing target directory.",
            });
          }
          const containers: Array<{ readonly path: string; readonly identity: PathIdentity }> = [];
          for (const location of [
            path.join(root, ".agents"),
            path.dirname(target.skillsPath),
            target.skillsPath,
          ]) {
            const actual = yield* evidence.optional(location);
            if (
              Option.isSome(actual) &&
              (!actual.value.isDirectory() || (yield* fs.realPath(location)) !== location)
            ) {
              return yield* ProjectContextPreflightError.make({
                operation: "inspect context storage",
                path: location,
                reason: "Context storage must be owned directories without symlinked ancestors.",
              });
            }
            if (Option.isSome(actual)) {
              containers.push({ path: location, identity: actual.value });
            }
          }
          const readFile = Effect.fnUntraced(function* (location: string) {
            const actual = yield* evidence.optional(location);
            if (Option.isNone(actual)) {
              return undefined;
            }
            if (!actual.value.isFile() || (yield* fs.realPath(location)) !== location) {
              return yield* ProjectContextPreflightError.make({
                operation: "inspect ownership file",
                path: location,
                reason: "Expected a regular file without symbolic links.",
              });
            }
            return yield* fs.readFileString(location);
          });
          const encoded = yield* readFile(target.registryPath);
          const registry: ProjectContextRegistry =
            encoded === undefined
              ? { version: 2, skills: [] }
              : yield* decodeProjectContextRegistry(encoded).pipe(
                  Effect.mapError((error) =>
                    ProjectContextPreflightError.make({
                      operation: "read project context",
                      path: target.registryPath,
                      reason: error.reason,
                    }),
                  ),
                );
          const routing = (yield* readFile(target.routingPath)) ?? "";
          const expectedRouting = yield* updateProjectContextRouting(routing, registry.skills).pipe(
            Effect.mapError((error) =>
              ProjectContextPreflightError.make({
                operation: "validate routing",
                path: target.routingPath,
                reason: error.reason,
              }),
            ),
          );
          if (routing !== expectedRouting) {
            return yield* ProjectContextPreflightError.make({
              operation: "validate routing",
              path: target.routingPath,
              reason:
                "Owned routes differ from the context manifest. Preserve edits and reconcile the managed section using Git/manual recovery before retrying.",
            });
          }
          const local: Array<ProjectContextLocalState> = [];
          for (const entry of registry.skills) {
            const destination = path.join(target.skillsPath, entry.name);
            const inspected = yield* Effect.gen(function* (): Effect.fn.Return<
              ProjectContextLocalState,
              | import("effect/PlatformError").PlatformError
              | import("../filesystem/PathEvidence.js").PathEvidenceError
              | import("../toolbox/Toolbox.js").ToolboxError
            > {
              const actual = yield* evidence.optional(destination);
              if (Option.isNone(actual)) {
                return { state: "missing", entry };
              }
              if (
                !actual.value.isDirectory() ||
                (yield* fs.realPath(destination)) !== destination
              ) {
                return {
                  state: "invalid",
                  entry,
                  reason: "Owned toolbox root is replaced or follows a symbolic link.",
                };
              }
              const digest = yield* toolbox.digest(destination);
              return {
                state: sameDigest(digest, entry.snapshot.digest) ? "current" : "drifted",
                entry,
                digest,
                identity: actual.value,
              };
            }).pipe(
              Effect.catch((error) =>
                Effect.succeed<ProjectContextLocalState>({
                  state: "invalid",
                  entry,
                  reason: String(error),
                }),
              ),
            );
            local.push(inspected);
          }
          const skillsDirectory = yield* evidence.optional(target.skillsPath);
          const unmanaged = Option.isNone(skillsDirectory)
            ? []
            : (yield* fs.readDirectory(target.skillsPath))
                .filter((name) => !registry.skills.some((entry) => entry.name === name))
                .toSorted();
          return { target, identity, containers, registry, encoded, routing, local, unmanaged };
        },
        Effect.mapError((error) =>
          error._tag === "ProjectContextPreflightError"
            ? error
            : ProjectContextPreflightError.make({
                operation: "inspect project context",
                path: "path" in error ? error.path : "target",
                reason: error._tag === "PathEvidenceError" ? error.reason : error.reason.message,
              }),
        ),
      );
      const apply = Effect.fn("ProjectContextState.apply")(function* (
        before: ProjectContextStateSnapshot,
        changes: ReadonlyArray<ProjectContextChange>,
      ) {
        if (changes.length === 0) {
          return before.registry;
        }
        const { target } = before;
        const retained: Array<{
          readonly path: string;
          readonly digest: ToolboxDigest;
          readonly identity: PathIdentity;
        }> = [];
        let partialState = false;
        let operation = "recheck context";
        let affected = target.registryPath;
        const recheck = Effect.gen(function* () {
          const current = yield* read({ invocationWorkingDirectory: target.rootPath });
          if (
            current.identity.dev !== before.identity.dev ||
            current.identity.ino !== before.identity.ino ||
            current.encoded !== before.encoded ||
            current.routing !== before.routing ||
            current.containers.length !== before.containers.length ||
            current.containers.some(
              (item, index) =>
                item.path !== before.containers[index]?.path ||
                item.identity.dev !== before.containers[index]?.identity.dev ||
                item.identity.ino !== before.containers[index]?.identity.ino,
            )
          ) {
            return yield* ProjectContextApplicationError.make({
              operation,
              path: target.rootPath,
              partialState: false,
              reason: "Target ownership or routes changed after preview.",
            });
          }
          const names = new Set<ProjectSkillRegistryEntry["name"]>();
          for (const change of changes) {
            if (names.has(change.entry.name)) {
              return yield* ProjectContextApplicationError.make({
                operation,
                path: change.entry.name,
                partialState: false,
                reason: "Duplicate context change.",
              });
            }
            names.add(change.entry.name);
            const local = current.local.find((value) => value.entry.name === change.entry.name);
            const destination = path.join(target.skillsPath, change.entry.name);
            if (change.kind === "add") {
              if (local !== undefined || Option.isSome(yield* evidence.optional(destination))) {
                return yield* ProjectContextApplicationError.make({
                  operation,
                  path: destination,
                  partialState: false,
                  reason: "Unmanaged or already-owned destination collision.",
                });
              }
            } else if (
              local === undefined ||
              local.state !== "current" ||
              !Equal.equals(
                local.entry,
                before.registry.skills.find((entry) => entry.name === change.entry.name),
              )
            ) {
              return yield* ProjectContextApplicationError.make({
                operation,
                path: destination,
                partialState: false,
                reason:
                  "Owned toolbox is missing, edited, invalid, or changed after preview; preserve edits before retrying.",
              });
            }
            if (change.kind !== "add" && local !== undefined && local.state === "current") {
              const previousLocal = before.local.find(
                (value) => value.entry.name === change.entry.name,
              );
              if (
                previousLocal === undefined ||
                previousLocal.state !== "current" ||
                previousLocal.identity.dev !== local.identity.dev ||
                previousLocal.identity.ino !== local.identity.ino
              ) {
                return yield* ProjectContextApplicationError.make({
                  operation,
                  path: destination,
                  partialState: false,
                  reason: "Owned toolbox physical identity changed after preview.",
                });
              }
            }
            if (
              change.kind !== "remove" &&
              !sameDigest(yield* toolbox.digest(change.staged), change.entry.snapshot.digest)
            ) {
              return yield* ProjectContextApplicationError.make({
                operation,
                path: change.staged,
                partialState: false,
                reason: "Prepared content changed before publication.",
              });
            }
          }
          const next: ProjectContextRegistry = {
            version: 2,
            skills: [
              ...before.registry.skills.filter((entry) => !names.has(entry.name)),
              ...changes.flatMap((change) => (change.kind === "remove" ? [] : [change.entry])),
            ],
          };
          const encoded = yield* encodeProjectContextRegistry(next);
          const routing = yield* updateProjectContextRouting(before.routing, next.skills);
          return { current, encoded, routing };
        });
        const publish = Effect.fnUntraced(function* (
          { current, encoded, routing }: Effect.Success<typeof recheck>,
          verify: Effect.Effect<void, ProjectContextApplicationError>,
        ) {
          yield* verify;
          yield* fs.makeDirectory(target.skillsPath, { recursive: true });
          const publicationState = yield* read({ invocationWorkingDirectory: target.rootPath });
          if (
            publicationState.identity.dev !== before.identity.dev ||
            publicationState.identity.ino !== before.identity.ino ||
            publicationState.encoded !== before.encoded ||
            publicationState.routing !== before.routing
          ) {
            return yield* ProjectContextApplicationError.make({
              operation: "recheck publication storage",
              path: target.rootPath,
              partialState: false,
              reason: "Target ownership changed while preparing storage.",
            });
          }
          const installed = new Map<ProjectSkillRegistryEntry["name"], PathIdentity>();
          for (const change of changes) {
            affected = path.join(target.skillsPath, change.entry.name);
            operation = `${change.kind} toolbox`;
            if (change.kind !== "add") {
              const local = current.local.find((value) => value.entry.name === change.entry.name);
              if (local === undefined || local.state !== "current") {
                return yield* ProjectContextApplicationError.make({
                  operation,
                  path: affected,
                  partialState,
                  reason: "Owned baseline unavailable.",
                });
              }
              yield* verify;
              const location = yield* writes.retain(affected);
              partialState = true;
              retained.push({ path: location, digest: local.digest, identity: local.identity });
            }
            if (change.kind !== "remove") {
              yield* verify;
              yield* fs.rename(change.staged, affected);
              partialState = true;
              installed.set(change.entry.name, yield* evidence.inspect(affected));
            }
          }
          const beforePublish = verify.pipe(
            Effect.mapError((error) => `${error.reason} Check ${error.path}`),
          );
          operation = "write routing";
          affected = target.routingPath;
          yield* verify;
          yield* writes.replaceFile(target.routingPath, routing, beforePublish);
          partialState = true;
          operation = "write manifest";
          affected = target.registryPath;
          yield* verify;
          yield* writes.replaceFile(target.registryPath, encoded, beforePublish);
          operation = "verify context";
          const verified = yield* read({ invocationWorkingDirectory: target.rootPath });
          if (
            verified.identity.dev !== before.identity.dev ||
            verified.identity.ino !== before.identity.ino ||
            verified.containers.length !== publicationState.containers.length ||
            verified.containers.some(
              (item, index) =>
                item.path !== publicationState.containers[index]?.path ||
                item.identity.dev !== publicationState.containers[index]?.identity.dev ||
                item.identity.ino !== publicationState.containers[index]?.identity.ino,
            ) ||
            verified.local.some(
              (local) =>
                installed.has(local.entry.name) &&
                (local.state !== "current" ||
                  local.identity.dev !== installed.get(local.entry.name)?.dev ||
                  local.identity.ino !== installed.get(local.entry.name)?.ino),
            ) ||
            verified.encoded !== encoded ||
            verified.routing !== routing ||
            changes.some(
              (change) =>
                change.kind !== "remove" &&
                verified.local.find((local) => local.entry.name === change.entry.name)?.state !==
                  "current",
            )
          ) {
            return yield* ProjectContextApplicationError.make({
              operation,
              path: target.registryPath,
              partialState: true,
              reason: "Published content/manifest/routes could not be verified.",
            });
          }
          for (const change of changes) {
            if (
              change.kind === "remove" &&
              Option.isSome(
                yield* evidence.optional(path.join(target.skillsPath, change.entry.name)),
              )
            ) {
              return yield* ProjectContextApplicationError.make({
                operation: "verify removal",
                path: path.join(target.skillsPath, change.entry.name),
                partialState: true,
                reason:
                  "Removed destination unexpectedly reappeared; retained prior content will be preserved.",
              });
            }
          }
          for (const old of retained) {
            if (!sameDigest(yield* toolbox.digest(old.path), old.digest)) {
              return yield* ProjectContextApplicationError.make({
                operation: "clean retained content",
                path: old.path,
                partialState: true,
                reason: "Retained previous content changed; preserve it and inspect manually.",
              });
            }
            yield* verify;
            yield* writes.removeDirectory(old.path, old.identity);
          }
          return verified.registry;
        });
        const lockPath = path.join(target.rootPath, ".dotai-context.lock");
        return yield* withWriterLock({
          fs,
          lockPath,
          resource: "Project context",
          lockError: (reason) =>
            ProjectContextApplicationError.make({
              operation: "lock project context",
              path: lockPath,
              partialState,
              reason: `${reason}. Stop context writers and verify none is active before removing a stale lock. Inspect the project before retrying.`,
            }),
          // A cancelled filesystem callback may still publish. Finish all managed
          // writes, verification and retained cleanup before admitting a new writer.
          use: (verify) =>
            recheck.pipe(
              Effect.flatMap((checked) => publish(checked, verify).pipe(Effect.uninterruptible)),
            ),
        }).pipe(
          Effect.mapError((error) => {
            const failure =
              error._tag === "ProjectContextApplicationError" ||
              error._tag === "ProjectContextPreflightError"
                ? error
                : { operation, path: affected, reason: String(error) };
            const recovery = partialState
              ? [
                  `Review Git changes before retrying. Preserve edits and back up ${target.registryPath}, ${target.routingPath}, and affected toolboxes.`,
                  `Retained prior content: ${retained.map((item) => item.path).join(", ") || "none verified"}.`,
                  `Prepared content: ${changes.flatMap((change) => (change.kind === "remove" ? [] : [change.staged])).join(", ") || "none"}.`,
                  "Inspect only these paths and matching ownership. Restore verified affected content or finish matching metadata manually. Preserve unrelated files.",
                ].join(" ")
              : "Review a fresh preview (no managed content was published).";
            return ProjectContextApplicationError.make({
              operation: failure.operation,
              path: failure.path,
              partialState,
              reason: `${failure.reason} ${recovery}`,
            });
          }),
        );
      });
      return ProjectContextState.of({ read, apply });
    }),
  );
}
