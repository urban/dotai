import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { Context, Effect, Layer, Runtime, Schema } from "effect";
import * as ChildProcess from "effect/unstable/process/ChildProcess";
import * as ChildProcessSpawner from "effect/unstable/process/ChildProcessSpawner";

import { SourceWorkspace } from "../source/SourceWorkspace";
import { ProjectContextCatalog } from "./ProjectContextCatalog";
import { planProjectContext } from "./ProjectContextPlan";
import { decodeProjectContextRegistry } from "./ProjectContextRegistry";
import { updateProjectContextRouting } from "./ProjectContextRouting";
import { resolveProjectContextTarget } from "./ProjectContextTarget";

type NormalizedSource = import("../source/Source").NormalizedSource;
type ProjectContextCatalogSkill = import("./ProjectContextCatalog").ProjectContextCatalogSkill;
type ProjectContextRegistry = import("./ProjectContextRegistry").ProjectContextRegistry;
type ProjectContextTarget = import("./ProjectContextTarget").ProjectContextTarget;
type ProjectSkillRegistryEntry = import("./ProjectContextRegistry").ProjectSkillRegistryEntry;
type PlatformError = import("effect/PlatformError").PlatformError;
type SourceInspectionEffect = ReturnType<SourceWorkspace["Service"]["stageNormalized"]>;
type SourceInspectionError = Effect.Error<SourceInspectionEffect>;

export type ProjectContextRegistryStatus =
  | { readonly _tag: "Empty" }
  | { readonly _tag: "Invalid"; readonly reason: string }
  | { readonly _tag: "Valid"; readonly registry: ProjectContextRegistry };

export type ProjectContextSourceStatus =
  | { readonly _tag: "NotRecorded" }
  | {
      readonly _tag: "Available";
      readonly skills: ReadonlyArray<ProjectContextCatalogSkill>;
      readonly source: NormalizedSource;
    }
  | { readonly _tag: "Unavailable"; readonly reason: string; readonly source: NormalizedSource };

export type ProjectContextToolboxStatus =
  | { readonly _tag: "Current"; readonly name: string }
  | { readonly _tag: "Drifted"; readonly actualDigest: string; readonly name: string }
  | { readonly _tag: "Invalid"; readonly name: string; readonly reason: string }
  | { readonly _tag: "Missing"; readonly name: string };

export type ProjectContextRoutingStatus =
  | { readonly _tag: "Current" }
  | { readonly _tag: "Drifted" }
  | { readonly _tag: "Malformed"; readonly reason: string };

export type ProjectContextSynchronizationStatus =
  | { readonly _tag: "Synchronized" }
  | { readonly _tag: "OutOfSync" }
  | { readonly _tag: "Unknown"; readonly reason: string };

export interface ProjectContextStatusReport {
  readonly conflicts: ReadonlyArray<string>;
  readonly ignoredPaths: ReadonlyArray<string>;
  readonly managedCurrent: ReadonlyArray<string>;
  readonly managedRetired: ReadonlyArray<string>;
  readonly managedUnclassified: ReadonlyArray<string>;
  readonly registry: ProjectContextRegistryStatus;
  readonly routing: ProjectContextRoutingStatus;
  readonly source: ProjectContextSourceStatus;
  readonly sourceDrift: ReadonlyArray<string>;
  readonly synchronization: ProjectContextSynchronizationStatus;
  readonly target: ProjectContextTarget;
  readonly toolboxes: ReadonlyArray<ProjectContextToolboxStatus>;
}

export class ProjectContextStatusInspectionError extends Schema.TaggedError<ProjectContextStatusInspectionError>()(
  "ProjectContextStatusInspectionError",
  {
    operation: Schema.String,
    path: Schema.String,
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

const compareCodePoints = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const platformReason = (error: PlatformError): string => error.reason.message;

const sourceErrorReason = (error: SourceInspectionError): string =>
  error._tag === "PlatformError"
    ? error.reason.message
    : error._tag === "DiscoveryRootNotFoundError"
      ? "Discovery root was not found."
      : error._tag === "MissingHomeDirectoryError"
        ? error.message
        : error.reason;

const inspectionError = (
  operation: string,
  path: string,
  reason: string,
): ProjectContextStatusInspectionError =>
  ProjectContextStatusInspectionError.make({ operation, path, reason });

const names = (entries: ReadonlyArray<ProjectSkillRegistryEntry>): ReadonlyArray<string> =>
  entries.map((entry) => entry.name).toSorted(compareCodePoints);

export class ProjectContextStatus extends Context.Service<
  ProjectContextStatus,
  {
    readonly inspect: (options: {
      readonly invocationWorkingDirectory: string;
      readonly requestedTarget?: string;
    }) => Effect.Effect<
      ProjectContextStatusReport,
      ProjectContextStatusInspectionError,
      import("effect/Scope").Scope
    >;
  }
>()("@urban/dotai/project-context/ProjectContextStatus") {
  static readonly layer = Layer.effect(
    ProjectContextStatus,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const childProcessSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const sourceWorkspace = yield* SourceWorkspace;
      const catalog = yield* ProjectContextCatalog;

      const readRegistryStatus = Effect.fnUntraced(function* (
        target: ProjectContextTarget,
        canonicalTarget: string,
      ): Effect.fn.Return<ProjectContextRegistryStatus, ProjectContextStatusInspectionError> {
        const exists = yield* fileSystem
          .exists(target.registryPath)
          .pipe(
            Effect.mapError((error) =>
              inspectionError("inspect registry", target.registryPath, platformReason(error)),
            ),
          );
        if (!exists) {
          return { _tag: "Empty" };
        }

        const info = yield* fileSystem
          .stat(target.registryPath)
          .pipe(
            Effect.mapError((error) =>
              inspectionError("inspect registry", target.registryPath, platformReason(error)),
            ),
          );
        if (info.type !== "File") {
          return { _tag: "Invalid", reason: "Expected a regular registry file." };
        }
        const canonicalRegistry = yield* fileSystem
          .realPath(target.registryPath)
          .pipe(
            Effect.mapError((error) =>
              inspectionError("inspect registry", target.registryPath, platformReason(error)),
            ),
          );
        if (
          canonicalRegistry !==
          path.join(canonicalTarget, ".agents", "context", "project-skills.json")
        ) {
          return {
            _tag: "Invalid",
            reason: "The registry path cannot contain symbolic links.",
          };
        }

        const content = yield* fileSystem
          .readFileString(target.registryPath)
          .pipe(
            Effect.mapError((error) =>
              inspectionError("read registry", target.registryPath, platformReason(error)),
            ),
          );

        return yield* decodeProjectContextRegistry(content).pipe(
          Effect.match({
            onFailure: (error): ProjectContextRegistryStatus => ({
              _tag: "Invalid",
              reason: error.reason,
            }),
            onSuccess: (registry): ProjectContextRegistryStatus => ({ _tag: "Valid", registry }),
          }),
        );
      });

      const inspectSource = (
        source: NormalizedSource,
      ): Effect.Effect<ProjectContextSourceStatus, never, import("effect/Scope").Scope> =>
        sourceWorkspace.stageNormalized(source).pipe(
          Effect.flatMap((staged) => catalog.discover(staged.selectionPath)),
          Effect.match({
            onFailure: (error): ProjectContextSourceStatus => ({
              _tag: "Unavailable",
              reason:
                error._tag === "ProjectContextCatalogInvalidError"
                  ? error.reason
                  : sourceErrorReason(error),
              source,
            }),
            onSuccess: (skills): ProjectContextSourceStatus => ({
              _tag: "Available",
              skills,
              source,
            }),
          }),
        );

      const inspectToolbox = Effect.fnUntraced(function* (
        target: ProjectContextTarget,
        canonicalTarget: string,
        managed: ProjectSkillRegistryEntry,
      ): Effect.fn.Return<ProjectContextToolboxStatus> {
        const destination = path.join(target.skillsPath, managed.name);
        const existence = yield* fileSystem.exists(destination).pipe(
          Effect.match({
            onFailure: (error) => ({
              _tag: "Failure" as const,
              reason: platformReason(error),
            }),
            onSuccess: (value) => ({ _tag: "Success" as const, value }),
          }),
        );
        if (existence._tag === "Failure") {
          return { _tag: "Invalid", name: managed.name, reason: existence.reason };
        }
        if (!existence.value) {
          return { _tag: "Missing", name: managed.name };
        }

        const expectedCanonical = path.join(
          canonicalTarget,
          ".agents",
          "context",
          "project-skills",
          managed.name,
        );
        const canonical = yield* fileSystem.realPath(destination).pipe(
          Effect.match({
            onFailure: (error) => ({
              _tag: "Failure" as const,
              reason: platformReason(error),
            }),
            onSuccess: (value) => ({ _tag: "Success" as const, value }),
          }),
        );
        if (canonical._tag === "Failure") {
          return { _tag: "Invalid", name: managed.name, reason: canonical.reason };
        }
        if (canonical.value !== expectedCanonical) {
          return {
            _tag: "Invalid",
            name: managed.name,
            reason: "Managed toolbox paths cannot contain symbolic links.",
          };
        }

        const digest = yield* catalog.readToolbox(destination).pipe(
          Effect.flatMap(catalog.digestToolbox),
          Effect.match({
            onFailure: (error) => ({
              _tag: "Failure" as const,
              reason: error._tag === "PlatformError" ? platformReason(error) : error.reason,
            }),
            onSuccess: (value) => ({ _tag: "Success" as const, value }),
          }),
        );
        if (digest._tag === "Failure") {
          return { _tag: "Invalid", name: managed.name, reason: digest.reason };
        }

        return digest.value === managed.sourceDigest
          ? { _tag: "Current", name: managed.name }
          : { _tag: "Drifted", actualDigest: digest.value, name: managed.name };
      });

      const inspectRouting = Effect.fnUntraced(function* (
        target: ProjectContextTarget,
        canonicalTarget: string,
        registrySkills: ReadonlyArray<ProjectSkillRegistryEntry>,
      ): Effect.fn.Return<ProjectContextRoutingStatus> {
        const exists = yield* fileSystem
          .exists(target.routingPath)
          .pipe(Effect.orElseSucceed(() => false));
        const ownership = exists
          ? yield* Effect.all({
              canonical: fileSystem.realPath(target.routingPath),
              info: fileSystem.stat(target.routingPath),
            }).pipe(
              Effect.match({
                onFailure: (error) => ({
                  _tag: "Failure" as const,
                  reason: platformReason(error),
                }),
                onSuccess: (value) => ({ _tag: "Success" as const, value }),
              }),
            )
          : ({ _tag: "Success", value: undefined } as const);
        if (ownership._tag === "Failure") {
          return { _tag: "Malformed", reason: ownership.reason };
        }
        if (ownership.value !== undefined && ownership.value.info.type !== "File") {
          return { _tag: "Malformed", reason: "Expected AGENTS.md to be a regular file." };
        }
        if (
          ownership.value !== undefined &&
          ownership.value.canonical !== path.join(canonicalTarget, "AGENTS.md")
        ) {
          return { _tag: "Malformed", reason: "The routing path cannot contain symbolic links." };
        }

        const content = exists
          ? yield* fileSystem.readFileString(target.routingPath).pipe(
              Effect.match({
                onFailure: (error) => ({
                  _tag: "Failure" as const,
                  reason: platformReason(error),
                }),
                onSuccess: (value) => ({ _tag: "Success" as const, value }),
              }),
            )
          : ({ _tag: "Success", value: "" } as const);
        if (content._tag === "Failure") {
          return { _tag: "Malformed", reason: content.reason };
        }

        return yield* updateProjectContextRouting(content.value, registrySkills).pipe(
          Effect.match({
            onFailure: (error): ProjectContextRoutingStatus => ({
              _tag: "Malformed",
              reason: error.reason,
            }),
            onSuccess: (expected): ProjectContextRoutingStatus =>
              expected === content.value ? { _tag: "Current" } : { _tag: "Drifted" },
          }),
        );
      });

      const inspectIgnoredPaths = (
        target: ProjectContextTarget,
      ): Effect.Effect<ReadonlyArray<string>> => {
        const relativePaths = [
          "AGENTS.md",
          ".agents/context/project-skills.json",
          ".agents/context/project-skills",
        ];

        return Effect.filter(relativePaths, (relativePath) =>
          childProcessSpawner
            .exitCode(
              ChildProcess.make("git", ["check-ignore", "-q", "--", relativePath], {
                cwd: target.rootPath,
                stderr: "ignore",
                stdout: "ignore",
              }),
            )
            .pipe(
              Effect.map((exitCode) => exitCode === 0),
              Effect.orElseSucceed(() => false),
            ),
        );
      };

      const inspect = Effect.fnUntraced(function* (options: {
        readonly invocationWorkingDirectory: string;
        readonly requestedTarget?: string;
      }): Effect.fn.Return<
        ProjectContextStatusReport,
        ProjectContextStatusInspectionError,
        import("effect/Scope").Scope
      > {
        const target = resolveProjectContextTarget({
          invocationWorkingDirectory: options.invocationWorkingDirectory,
          path,
          ...(options.requestedTarget === undefined
            ? {}
            : { requestedTarget: options.requestedTarget }),
        });
        const targetInfo = yield* fileSystem
          .stat(target.rootPath)
          .pipe(
            Effect.mapError((error) =>
              inspectionError("inspect target", target.rootPath, platformReason(error)),
            ),
          );
        if (targetInfo.type !== "Directory") {
          return yield* inspectionError(
            "inspect target",
            target.rootPath,
            "Target is not a directory.",
          );
        }

        const canonicalTarget = yield* fileSystem
          .realPath(target.rootPath)
          .pipe(
            Effect.mapError((error) =>
              inspectionError("inspect target", target.rootPath, platformReason(error)),
            ),
          );
        const registry = yield* readRegistryStatus(target, canonicalTarget);
        const registrySkills = registry._tag === "Valid" ? registry.registry.skills : [];
        const source =
          registry._tag === "Valid"
            ? yield* inspectSource(registry.registry.source)
            : ({ _tag: "NotRecorded" } as const);
        const toolboxes = yield* Effect.forEach(registrySkills, (managed) =>
          inspectToolbox(target, canonicalTarget, managed),
        );
        const routing = yield* inspectRouting(target, canonicalTarget, registrySkills);
        const currentNames =
          source._tag === "Available"
            ? new Set(source.skills.map((skill) => skill.entry.name))
            : new Set<string>();
        const managedCurrent =
          source._tag === "Available"
            ? names(registrySkills.filter((skill) => currentNames.has(skill.name)))
            : [];
        const managedRetired =
          source._tag === "Available"
            ? names(registrySkills.filter((skill) => !currentNames.has(skill.name)))
            : [];
        const managedUnclassified = source._tag === "Unavailable" ? names(registrySkills) : [];
        const sourceDrift =
          registry._tag === "Valid" && source._tag === "Available"
            ? planProjectContext({
                currentSkills: source.skills.map((skill) => skill.entry),
                desiredSkillNames: names(registrySkills),
                registry: registry.registry,
                source: source.source,
              }).steps.flatMap((step) => (step._tag === "Replace" ? [step.skill.name] : []))
            : [];
        const managedNames = new Set(registrySkills.map((skill) => skill.name));
        const conflicts =
          source._tag === "Available"
            ? yield* Effect.filter(
                source.skills
                  .filter((skill) => !managedNames.has(skill.entry.name))
                  .map((skill) => skill.entry.name),
                (name) =>
                  fileSystem
                    .exists(path.join(target.skillsPath, name))
                    .pipe(Effect.orElseSucceed(() => false)),
              )
            : [];
        const ignoredPaths = yield* inspectIgnoredPaths(target);
        const localIsCurrent =
          toolboxes.every((toolbox) => toolbox._tag === "Current") &&
          routing._tag === "Current" &&
          conflicts.length === 0 &&
          sourceDrift.length === 0;
        const synchronization: ProjectContextSynchronizationStatus =
          registry._tag === "Invalid"
            ? { _tag: "Unknown", reason: "The registry is invalid." }
            : source._tag === "Unavailable"
              ? { _tag: "Unknown", reason: "The recorded source is unavailable." }
              : localIsCurrent
                ? { _tag: "Synchronized" }
                : { _tag: "OutOfSync" };

        return {
          conflicts: conflicts.toSorted(compareCodePoints),
          ignoredPaths,
          managedCurrent,
          managedRetired,
          managedUnclassified,
          registry,
          routing,
          source,
          sourceDrift,
          synchronization,
          target,
          toolboxes,
        };
      });

      return ProjectContextStatus.of({ inspect });
    }),
  ).pipe(Layer.provide(ProjectContextCatalog.layer));
}
