import { Effect, Layer } from "effect";
import { ProjectContextSync } from "./ProjectContextSync.js";
import { ProjectContextStatus } from "./ProjectContextStatus.js";
import { describeVersion } from "../source/SkillVersion.js";
import { CoreConfig } from "../../CoreConfig.js";
import { ProjectContext } from "../../ProjectContext.js";
type ProjectContextPreflightError = import("../../ProjectContext.js").ProjectContextPreflightError;
type ProjectContextStatusInspectionError =
  import("../../ProjectContext.js").ProjectContextStatusInspectionError;
type ContextInput = import("../../ProjectContext.js").ContextInput;
type ContextChanges = import("../../ProjectContext.js").ContextChanges;
type PreparedContext = import("../../ProjectContext.js").PreparedContext;
type ContextSourceStatus = import("../../ProjectContext.js").ContextSourceStatus;
type ContextStatus = import("../../ProjectContext.js").ContextStatus;
type Scope = import("effect/Scope").Scope;
type InternalPlan = import("./ProjectContextPlan.js").ProjectContextPlan;
type MissingHomeDirectoryError = import("../../CoreConfig.js").MissingHomeDirectoryError;
const describeChanges = (plan: InternalPlan): ContextChanges => ({
  added: plan.steps.flatMap((step) => (step._tag === "Add" ? [step.skill.name] : [])),
  updated: plan.steps.flatMap((step) => (step._tag === "Replace" ? [step.skill.name] : [])),
  removed: plan.steps.flatMap((step) => (step._tag === "Delete" ? [step.skill.name] : [])),
  catalogChanged: plan.sourceChanged,
});
export const projectContextLayer = Layer.effect(
  ProjectContext,
  Effect.gen(function* () {
    const sync = yield* ProjectContextSync;
    const status = yield* ProjectContextStatus;
    const config = yield* CoreConfig;
    const prepare = Effect.fn("ProjectContext.prepare")(function* (
      input: ContextInput,
    ): Effect.fn.Return<
      PreparedContext,
      ProjectContextPreflightError | MissingHomeDirectoryError,
      Scope
    > {
      const directories = yield* config.getDirectories;
      const prepared = yield* sync.preflight({
        invocationWorkingDirectory: directories.currentWorkingDirectory,
        ...(input.target === undefined ? undefined : { requestedTarget: input.target }),
        ...(input.mode === "remove"
          ? { mode: input.mode }
          : { mode: input.mode, catalog: input.catalog }),
      });
      return {
        ...(prepared.mode === "remove"
          ? { mode: prepared.mode, source: prepared.source }
          : { mode: prepared.mode, source: prepared.source }),
        target: { rootPath: prepared.target.rootPath },
        diagnostics: prepared.diagnostics,
        currentSkills: prepared.currentSkills.map((skill) => ({
          name: skill.name,
          description: skill.description,
          category: skill.category,
          draft: skill.draft,
          sourceLabel: skill.sourceLabel,
          snapshot: describeVersion(skill.snapshot),
          comparison:
            skill.comparison.kind === "update"
              ? { kind: "update", current: describeVersion(skill.comparison.current) }
              : { kind: skill.comparison.kind },
        })),
        preview: (names) =>
          prepared.preview(names).pipe(
            Effect.map((preview) => ({
              noOp: preview.noOp,
              changes: describeChanges(preview.plan),
            })),
          ),
        apply: (names) =>
          prepared.apply(names).pipe(
            Effect.map((receipt) => ({
              changes: describeChanges(receipt.plan),
              target: { rootPath: receipt.target.rootPath },
            })),
            Effect.withSpan(`ProjectContext.${prepared.mode}`),
          ),
      };
    });
    const inspect = Effect.fn("ProjectContext.status")(function* (input: {
      readonly target?: string;
    }): Effect.fn.Return<
      ContextStatus,
      ProjectContextStatusInspectionError | MissingHomeDirectoryError,
      Scope
    > {
      const directories = yield* config.getDirectories;
      const report = yield* status.inspect({
        invocationWorkingDirectory: directories.currentWorkingDirectory,
        ...(input.target === undefined ? undefined : { requestedTarget: input.target }),
      });
      return {
        hasContext: report.registry._tag === "Valid",
        target: { rootPath: report.target.rootPath },
        toolboxes: report.toolboxes,
        conflicts: report.conflicts,
        git: report.git,
        synchronization: report.synchronization,
        sources: report.sources.map((source): ContextSourceStatus => ({
          name: source.name,
          catalog: source.catalog,
          snapshot: describeVersion(source.snapshot),
          sourceLabel: source.sourceLabel,
          ...("available" in source
            ? { state: source.state, available: describeVersion(source.available) }
            : { state: source.state, reason: source.reason }),
        })),
      };
    });
    return ProjectContext.of({ prepare, status: inspect });
  }),
);
