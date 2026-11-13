import { Context, Effect, FileSystem, Layer } from "effect";
import { PathEvidence } from "../filesystem/PathEvidence";
import { SafeWrites } from "../filesystem/SafeWrites";
import { sameOrigin } from "../source/SkillSnapshot";
import { ProjectContextCatalog } from "./ProjectContextCatalog";
import {
  ProjectContextApplicationError,
  ProjectContextDesiredSetInvalidError,
  ProjectContextPreflightError,
} from "./ProjectContextErrors";
import { contextEntryNeedsUpdate, planProjectContext } from "./ProjectContextPlan";
import { ProjectContextState } from "./ProjectContextState";
export {
  ProjectContextApplicationError,
  ProjectContextDesiredSetInvalidError,
  ProjectContextPreflightError,
} from "./ProjectContextErrors";
type ProjectContextCatalogInput = import("./ProjectContextCatalog").ProjectContextCatalogInput;
type ProjectContextCatalogSkill = import("./ProjectContextCatalog").ProjectContextCatalogSkill;
type ProjectSkillRegistryEntry = import("./ProjectContextRegistry").ProjectSkillRegistryEntry;
type ProjectContextRegistry = import("./ProjectContextRegistry").ProjectContextRegistry;
type ProjectContextPlan = import("./ProjectContextPlan").ProjectContextPlan;
type ProjectContextTarget = import("./ProjectContextTarget").ProjectContextTarget;
type ProjectContextChange = import("./ProjectContextState").ProjectContextChange;
export interface ProjectContextSelectableSkill extends ProjectSkillRegistryEntry {
  readonly category: string;
  readonly sourceLabel: string;
}
export interface ProjectContextApplyReceipt {
  readonly plan: ProjectContextPlan;
  readonly registry: ProjectContextRegistry;
  readonly target: ProjectContextTarget;
}
export interface ProjectContextSyncPreview {
  readonly noOp: boolean;
  readonly plan: ProjectContextPlan;
}
export interface PreparedProjectContextSync {
  readonly mode: "add" | "sync";
  readonly apply: (
    names: ReadonlyArray<string>,
  ) => Effect.Effect<
    ProjectContextApplyReceipt,
    ProjectContextApplicationError | ProjectContextDesiredSetInvalidError
  >;
  readonly currentSkills: ReadonlyArray<ProjectContextSelectableSkill>;
  readonly diagnostics: ReadonlyArray<{ readonly name: string; readonly reason: string }>;
  readonly plan: (
    names: ReadonlyArray<string>,
  ) => Effect.Effect<ProjectContextPlan, ProjectContextDesiredSetInvalidError>;
  readonly preview: (
    names: ReadonlyArray<string>,
  ) => Effect.Effect<ProjectContextSyncPreview, ProjectContextDesiredSetInvalidError>;
  readonly registry: ProjectContextRegistry;
  readonly source: ProjectContextCatalogInput;
  readonly target: ProjectContextTarget;
}
export interface ProjectContextPreflightOptions {
  readonly invocationWorkingDirectory: string;
  readonly requestedTarget?: string;
  readonly catalog: ProjectContextCatalogInput;
  readonly mode: "add" | "sync";
}
export class ProjectContextSync extends Context.Service<
  ProjectContextSync,
  {
    readonly preflight: (
      options: ProjectContextPreflightOptions,
    ) => Effect.Effect<
      PreparedProjectContextSync,
      ProjectContextPreflightError,
      import("effect/Scope").Scope
    >;
  }
>()("@urban/dotai/project-context/ProjectContextSync") {
  static readonly layer = Layer.effect(
    ProjectContextSync,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const evidence = yield* PathEvidence;
      const writes = yield* SafeWrites;
      const state = yield* ProjectContextState;
      const catalog = yield* ProjectContextCatalog;
      const preflight = Effect.fnUntraced(function* (options: ProjectContextPreflightOptions) {
        const before = yield* state.read(options);
        const loaded = yield* catalog.load(options.catalog).pipe(
          Effect.mapError((error) =>
            ProjectContextPreflightError.make({
              operation: "inspect catalog",
              path: error.path,
              reason: error.reason,
            }),
          ),
        );
        const candidates: Array<ProjectContextCatalogSkill> = [];
        const diagnostics = [...loaded.diagnostics];
        for (const available of loaded.skills) {
          const owned = before.registry.skills.find((entry) => entry.name === available.entry.name);
          if (options.mode === "add") {
            if (owned === undefined && !available.internal) candidates.push(available);
            continue;
          }
          if (owned === undefined) continue;
          if (!sameOrigin(owned.snapshot, available.entry.snapshot)) {
            diagnostics.push({
              name: owned.name,
              reason:
                "Catalog name belongs to a different original source; synchronization cannot retarget ownership.",
            });
            continue;
          }
          const local = before.local.find((value) => value.entry.name === owned.name);
          if (local?.state !== "current") {
            diagnostics.push({
              name: owned.name,
              reason: `Owned local toolbox is ${local?.state ?? "unavailable"}; preserve edits and resolve ownership before updating.`,
            });
            continue;
          }
          if (contextEntryNeedsUpdate(owned, available.entry)) candidates.push(available);
        }
        if (options.mode === "sync")
          for (const owned of before.registry.skills)
            if (
              !loaded.skills.some((available) => available.entry.name === owned.name) &&
              !diagnostics.some((diagnostic) => diagnostic.name === owned.name)
            )
              diagnostics.push({
                name: owned.name,
                reason:
                  "Recorded source is retired or unavailable in this catalog; installed context is preserved.",
              });
        const availableNames = new Set(candidates.map((skill) => skill.entry.name));
        const plan = (names: ReadonlyArray<string>) =>
          Effect.gen(function* () {
            const invalid = names.find(
              (name, index) => !availableNames.has(name) || names.indexOf(name) !== index,
            );
            if (invalid !== undefined)
              return yield* ProjectContextDesiredSetInvalidError.make({
                reason: `Project skill '${invalid}' is not an eligible unique ${options.mode} selection.`,
                skillName: invalid,
              });
            return planProjectContext({
              mode: options.mode,
              currentSkills: candidates.map((skill) => skill.entry),
              selectedSkillNames: names,
              registry: before.registry,
            });
          });
        const preview = (names: ReadonlyArray<string>) =>
          plan(names).pipe(
            Effect.map((plan) => ({
              noOp: plan.steps.every((step) => step._tag === "Noop"),
              plan,
            })),
          );
        const apply = Effect.fnUntraced(function* (names: ReadonlyArray<string>) {
          const selectedPlan = yield* plan(names);
          const selected = selectedPlan.steps.filter(
            (step) => step._tag === "Add" || step._tag === "Replace",
          );
          if (selected.length === 0)
            return { plan: selectedPlan, registry: before.registry, target: before.target };
          const parent = yield* fs
            .makeTempDirectory({ directory: before.target.rootPath, prefix: ".dotai-context-" })
            .pipe(
              Effect.mapError((error) =>
                ProjectContextApplicationError.make({
                  operation: "prepare toolboxes",
                  path: before.target.rootPath,
                  reason: String(error),
                  partialState: false,
                }),
              ),
            );
          const parentIdentity = yield* evidence.inspect(parent).pipe(
            Effect.mapError((error) =>
              ProjectContextApplicationError.make({
                operation: "prepare toolboxes",
                path: parent,
                reason: String(error),
                partialState: false,
              }),
            ),
          );
          const changes: Array<ProjectContextChange> = [];
          let publicationVerified = false;
          return yield* Effect.gen(function* () {
            for (const step of selected) {
              const available = candidates.find((skill) => skill.entry.name === step.skill.name);
              if (available === undefined)
                return yield* ProjectContextApplicationError.make({
                  operation: "capture toolbox",
                  path: step.skill.name,
                  reason: "Selected catalog item is unavailable.",
                  partialState: false,
                });
              const captured = yield* available.capture(parent);
              changes.push({
                kind: step._tag === "Add" ? "add" : "replace",
                entry: captured.entry,
                staged: captured.path,
              });
            }
            const registry = yield* state.apply(before, changes);
            publicationVerified = true;
            const actualParent = yield* evidence.inspect(parent);
            if (
              !actualParent.isDirectory() ||
              actualParent.dev !== parentIdentity.dev ||
              actualParent.ino !== parentIdentity.ino
            )
              return yield* ProjectContextApplicationError.make({
                operation: "clean staging",
                path: parent,
                partialState: true,
                reason: "Private staging identity changed; preserve it for manual inspection.",
              });
            yield* writes.removeEmptyDirectory(parent);
            return { plan: selectedPlan, registry, target: before.target };
          }).pipe(
            Effect.mapError((error) =>
              error._tag === "ProjectContextApplicationError"
                ? ProjectContextApplicationError.make({
                    operation: error.operation,
                    path: error.path,
                    partialState: error.partialState,
                    reason: `${error.reason} Private prepared material, if retained: ${parent}. Preserve it while reviewing Git/manual recovery.`,
                  })
                : ProjectContextApplicationError.make({
                    operation: "prepare/apply context",
                    path: parent,
                    reason: `${String(error)} Private prepared material retained at ${parent}; inspect only this invocation's material before cleanup.`,
                    partialState: publicationVerified,
                  }),
            ),
          );
        });
        return {
          mode: options.mode,
          apply,
          currentSkills: candidates.map((skill) => ({
            ...skill.entry,
            category: skill.category,
            sourceLabel: skill.sourceLabel,
          })),
          diagnostics,
          plan,
          preview,
          registry: before.registry,
          source: options.catalog,
          target: before.target,
        };
      });
      return ProjectContextSync.of({ preflight });
    }),
  ).pipe(Layer.provide(Layer.mergeAll(ProjectContextCatalog.layer, ProjectContextState.layer)));
}
