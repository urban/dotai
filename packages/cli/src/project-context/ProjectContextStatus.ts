import { Context, Effect, Layer, Runtime, Schema } from "effect";
import { ProjectContextState } from "./ProjectContextState";
type ProjectContextRegistry = import("./ProjectContextRegistry").ProjectContextRegistry;
type ProjectContextTarget = import("./ProjectContextTarget").ProjectContextTarget;
export type ProjectContextToolboxStatus =
  | { readonly _tag: "Current"; readonly name: string }
  | { readonly _tag: "Drifted"; readonly actualDigest: string; readonly name: string }
  | { readonly _tag: "Invalid"; readonly name: string; readonly reason: string }
  | { readonly _tag: "Missing"; readonly name: string };
export interface ProjectContextStatusReport {
  readonly registry:
    | { readonly _tag: "Empty" }
    | { readonly _tag: "Valid"; readonly registry: ProjectContextRegistry };
  readonly target: ProjectContextTarget;
  readonly toolboxes: ReadonlyArray<ProjectContextToolboxStatus>;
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
      const state = yield* ProjectContextState;
      const inspect = (options: {
        readonly invocationWorkingDirectory: string;
        readonly requestedTarget?: string;
      }) =>
        state.read(options).pipe(
          Effect.map((current): ProjectContextStatusReport => ({
            target: current.target,
            registry:
              current.encoded === undefined
                ? { _tag: "Empty" }
                : { _tag: "Valid", registry: current.registry },
            toolboxes: current.local.map((local): ProjectContextToolboxStatus =>
              local.state === "current"
                ? { _tag: "Current", name: local.entry.name }
                : local.state === "drifted"
                  ? { _tag: "Drifted", name: local.entry.name, actualDigest: local.digest.sha256 }
                  : local.state === "missing"
                    ? { _tag: "Missing", name: local.entry.name }
                    : { _tag: "Invalid", name: local.entry.name, reason: local.reason },
            ),
          })),
          Effect.mapError((error) =>
            ProjectContextStatusInspectionError.make({
              operation: error.operation,
              path: error.path,
              reason: error.reason,
            }),
          ),
        );
      return ProjectContextStatus.of({ inspect });
    }),
  ).pipe(Layer.provide(ProjectContextState.layer));
}
