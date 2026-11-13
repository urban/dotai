import { Context, Effect, FileSystem, Layer, Path, Runtime, Schema } from "effect";
import * as ChildProcess from "effect/unstable/process/ChildProcess";
import * as ChildProcessSpawner from "effect/unstable/process/ChildProcessSpawner";
import { contextSourceLabel, ProjectContextCatalog } from "./ProjectContextCatalog";
import { contextEntryNeedsUpdate } from "./ProjectContextPlan";
import { ProjectContextState } from "./ProjectContextState";
type ProjectContextRegistry = import("./ProjectContextRegistry").ProjectContextRegistry;
type ProjectContextTarget = import("./ProjectContextTarget").ProjectContextTarget;
type SkillSnapshot = import("../source/SkillSnapshot").SkillSnapshot;
type Scope = import("effect/Scope").Scope;
export type ProjectContextToolboxStatus =
  | { readonly _tag: "Current"; readonly name: string }
  | { readonly _tag: "Drifted"; readonly actualDigest: string; readonly name: string }
  | { readonly _tag: "Invalid"; readonly name: string; readonly reason: string }
  | { readonly _tag: "Missing"; readonly name: string };
export type ProjectContextSourceStatus = {
  readonly name: string;
  readonly catalog: "source" | "registry";
  readonly snapshot: SkillSnapshot;
  readonly sourceLabel: string;
} & (
  | { readonly state: "current" | "update-available"; readonly available: SkillSnapshot }
  | {
      readonly state: "retired" | "unavailable" | "identity-conflict" | "unverified";
      readonly reason: string;
    }
);
export type ProjectContextGitAdvisory =
  | { readonly state: "unavailable" }
  | {
      readonly state: "repository";
      readonly ignoredPaths: ReadonlyArray<string>;
      readonly untrackedPaths: ReadonlyArray<string>;
    };
export interface ProjectContextStatusReport {
  readonly registry:
    | { readonly _tag: "Empty" }
    | { readonly _tag: "Valid"; readonly registry: ProjectContextRegistry };
  readonly target: ProjectContextTarget;
  readonly toolboxes: ReadonlyArray<ProjectContextToolboxStatus>;
  readonly sources: ReadonlyArray<ProjectContextSourceStatus>;
  readonly conflicts: ReadonlyArray<string>;
  readonly git: ProjectContextGitAdvisory;
  readonly synchronization:
    | { readonly state: "current" }
    | { readonly state: "changes" }
    | { readonly state: "unknown"; readonly reason: string };
}
export class ProjectContextStatusInspectionError extends Schema.TaggedError<ProjectContextStatusInspectionError>()(
  "ProjectContextStatusInspectionError",
  { operation: Schema.String, path: Schema.String, reason: Schema.String },
) {
  override readonly [Runtime.errorExitCode] = 1;
}
export class ProjectContextStatus extends Context.Service<
  ProjectContextStatus,
  {
    readonly inspect: (options: {
      readonly invocationWorkingDirectory: string;
      readonly requestedTarget?: string;
    }) => Effect.Effect<ProjectContextStatusReport, ProjectContextStatusInspectionError, Scope>;
  }
>()("@urban/dotai/project-context/ProjectContextStatus") {
  static readonly layer = Layer.effect(
    ProjectContextStatus,
    Effect.gen(function* () {
      const state = yield* ProjectContextState;
      const catalog = yield* ProjectContextCatalog;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
      const inspectGit = Effect.fnUntraced(function* (
        target: ProjectContextTarget,
      ): Effect.fn.Return<ProjectContextGitAdvisory> {
        const repository = yield* processes
          .exitCode(
            ChildProcess.make("git", ["rev-parse", "--is-inside-work-tree"], {
              cwd: target.rootPath,
              stdout: "ignore",
              stderr: "ignore",
            }),
          )
          .pipe(Effect.match({ onFailure: () => false, onSuccess: (code) => code === 0 }));
        if (!repository) return { state: "unavailable" };
        const managed = [
          "AGENTS.md",
          ".agents/context/project-skills.json",
          ".agents/context/project-skills",
        ];
        const ignoredPaths: Array<string> = [];
        const untrackedPaths: Array<string> = [];
        for (const location of managed) {
          if (
            yield* processes
              .exitCode(
                ChildProcess.make("git", ["check-ignore", "-q", "--", location], {
                  cwd: target.rootPath,
                  stdout: "ignore",
                  stderr: "ignore",
                }),
              )
              .pipe(Effect.match({ onFailure: () => false, onSuccess: (code) => code === 0 }))
          )
            ignoredPaths.push(location);
          if (
            (yield* fs
              .exists(path.join(target.rootPath, location))
              .pipe(Effect.match({ onFailure: () => false, onSuccess: (exists) => exists }))) &&
            !(yield* processes
              .exitCode(
                ChildProcess.make("git", ["ls-files", "--error-unmatch", "--", location], {
                  cwd: target.rootPath,
                  stdout: "ignore",
                  stderr: "ignore",
                }),
              )
              .pipe(Effect.match({ onFailure: () => true, onSuccess: (code) => code === 0 })))
          )
            untrackedPaths.push(location);
        }
        return { state: "repository", ignoredPaths, untrackedPaths };
      });
      const inspect = Effect.fnUntraced(function* (options: {
        readonly invocationWorkingDirectory: string;
        readonly requestedTarget?: string;
      }): Effect.fn.Return<ProjectContextStatusReport, ProjectContextStatusInspectionError, Scope> {
        const current = yield* state.read(options).pipe(
          Effect.mapError((error) =>
            ProjectContextStatusInspectionError.make({
              operation: error.operation,
              path: error.path,
              reason: error.reason,
            }),
          ),
        );
        const observed = yield* catalog.observe(current.registry.skills);
        const sources: Array<ProjectContextSourceStatus> = [];
        for (const entry of current.registry.skills) {
          const observation = observed.find((item) => item.name === entry.name);
          if (observation === undefined) {
            sources.push({
              name: entry.name,
              catalog: entry.catalog,
              snapshot: entry.snapshot,
              sourceLabel: contextSourceLabel(entry),
              state: "unavailable",
              reason: "Recorded source could not be inspected; installed snapshot is preserved.",
            });
          } else if (observation.state === "available") {
            sources.push({
              name: entry.name,
              catalog: entry.catalog,
              snapshot: entry.snapshot,
              sourceLabel: contextSourceLabel(entry),
              available: observation.entry.snapshot,
              state: contextEntryNeedsUpdate(entry, observation.entry)
                ? "update-available"
                : "current",
            });
          } else {
            sources.push({
              name: entry.name,
              catalog: entry.catalog,
              snapshot: entry.snapshot,
              sourceLabel: contextSourceLabel(entry),
              state: observation.state,
              reason: observation.reason,
            });
          }
        }
        const toolboxes = current.local.map((local): ProjectContextToolboxStatus =>
          local.state === "current"
            ? { _tag: "Current", name: local.entry.name }
            : local.state === "drifted"
              ? { _tag: "Drifted", name: local.entry.name, actualDigest: local.digest.sha256 }
              : local.state === "missing"
                ? { _tag: "Missing", name: local.entry.name }
                : { _tag: "Invalid", name: local.entry.name, reason: local.reason },
        );
        const changes =
          toolboxes.some((item) => item._tag !== "Current") ||
          sources.some((item) => item.state === "update-available") ||
          current.unmanaged.length > 0;
        const unknown = sources.some(
          (item) => item.state !== "current" && item.state !== "update-available",
        );
        return {
          target: current.target,
          registry:
            current.encoded === undefined
              ? { _tag: "Empty" }
              : { _tag: "Valid", registry: current.registry },
          toolboxes,
          sources,
          conflicts: current.unmanaged,
          git: yield* inspectGit(current.target),
          synchronization: changes
            ? { state: "changes" }
            : unknown
              ? {
                  state: "unknown",
                  reason:
                    "One or more recorded sources cannot be compared without resolving availability or explicitly fetching.",
                }
              : { state: "current" },
        };
      });
      return ProjectContextStatus.of({ inspect });
    }),
  ).pipe(Layer.provide(Layer.mergeAll(ProjectContextState.layer, ProjectContextCatalog.layer)));
}
