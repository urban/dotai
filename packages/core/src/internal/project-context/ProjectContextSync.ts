import { Context, Effect, FileSystem, Layer, Schema } from "effect";
import { PathEvidence } from "../filesystem/PathEvidence.js";
import { SafeWrites } from "../filesystem/SafeWrites.js";
import { contextSourceLabel, ProjectContextCatalog } from "./ProjectContextCatalog.js";
import {
  ProjectContextApplicationError,
  ProjectContextDesiredSetInvalidError,
  ProjectContextPreflightError,
} from "../../ProjectContext.js";
import { contextEntryNeedsUpdate, planProjectContext } from "./ProjectContextPlan.js";
import { ProjectSkillNameSchema } from "./ProjectContextRegistry.js";
import { ProjectContextState } from "./ProjectContextState.js";
export {
  ProjectContextApplicationError,
  ProjectContextDesiredSetInvalidError,
  ProjectContextPreflightError,
} from "../../ProjectContext.js";
type ProjectContextCatalogInput = import("./ProjectContextCatalog.js").ProjectContextCatalogInput;
type ProjectContextCatalogSkill = import("./ProjectContextCatalog.js").ProjectContextCatalogSkill;
type ProjectSkillRegistryEntry = import("./ProjectContextRegistry.js").ProjectSkillRegistryEntry;
type ProjectContextRegistry = import("./ProjectContextRegistry.js").ProjectContextRegistry;
type ProjectContextPlan = import("./ProjectContextPlan.js").ProjectContextPlan;
type ProjectContextTarget = import("./ProjectContextTarget.js").ProjectContextTarget;
type Scope = import("effect/Scope").Scope;
type SkillSnapshot = import("../source/SkillSnapshot.js").SkillSnapshot;
type ProjectContextChange = import("./ProjectContextState.js").ProjectContextChange;
export interface ProjectContextSelectableSkill extends ProjectSkillRegistryEntry {
  readonly category: string;
  readonly sourceLabel: string;
  readonly comparison:
    | { readonly kind: "new" }
    | { readonly kind: "update"; readonly current: SkillSnapshot }
    | { readonly kind: "remove" };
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
interface PreparedContextOperation {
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
  readonly target: ProjectContextTarget;
}
export type PreparedProjectContextSync = PreparedContextOperation &
  (
    | { readonly mode: "add" | "sync"; readonly source: ProjectContextCatalogInput }
    | { readonly mode: "remove"; readonly source: { readonly kind: "installed" } }
  );
export type ProjectContextPreflightOptions = {
  readonly invocationWorkingDirectory: string;
  readonly requestedTarget?: string;
} & (
  | { readonly mode: "add" | "sync"; readonly catalog: ProjectContextCatalogInput }
  | { readonly mode: "remove" }
);
export class ProjectContextSync extends Context.Service<
  ProjectContextSync,
  {
    readonly preflight: (
      options: ProjectContextPreflightOptions,
    ) => Effect.Effect<PreparedProjectContextSync, ProjectContextPreflightError, Scope>;
  }
>()("@urban/dotai-core/internal/project-context/ProjectContextSync") {
  static readonly layer = Layer.effect(
    ProjectContextSync,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const evidence = yield* PathEvidence;
      const writes = yield* SafeWrites;
      const state = yield* ProjectContextState;
      const catalog = yield* ProjectContextCatalog;
      const preflight = Effect.fnUntraced(function* (
        options: ProjectContextPreflightOptions,
      ): Effect.fn.Return<PreparedProjectContextSync, ProjectContextPreflightError, Scope> {
        const before = yield* state.read(options);
        const loaded =
          options.mode === "remove"
            ? { skills: [], diagnostics: [] }
            : yield* catalog.load(options.catalog).pipe(
                Effect.mapError((error) =>
                  ProjectContextPreflightError.make({
                    operation: "inspect catalog",
                    path: error.path,
                    reason: error.reason,
                  }),
                ),
              );
        const candidates: Array<ProjectContextCatalogSkill> = [];
        const diagnostics: Array<{ readonly name: string; readonly reason: string }> = [
          ...loaded.diagnostics,
        ];
        if (options.mode !== "add") {
          for (const local of before.local) {
            if (local.state !== "current") {
              diagnostics.push({
                name: local.entry.name,
                reason:
                  local.state === "drifted"
                    ? "This project copy has local edits. Back them up and restore the managed copy before " +
                      (options.mode === "sync" ? "syncing." : "removal.")
                    : local.state === "missing"
                      ? "This project copy is missing. Restore it from Git before continuing."
                      : "This project copy could not be verified. Preserve your edits and check the installed files.",
              });
            }
          }
        }
        for (const available of loaded.skills) {
          const owned = before.registry.skills.find((entry) => entry.name === available.entry.name);
          if (options.mode === "add") {
            if (owned === undefined && !available.internal) {
              candidates.push(available);
            }
            continue;
          }
          if (owned === undefined) {
            continue;
          }
          if (
            !(yield* catalog.matchesSource(owned, available.entry).pipe(
              Effect.mapError((error) =>
                ProjectContextPreflightError.make({
                  operation: "check source continuity",
                  path: error.path,
                  reason: error.reason,
                }),
              ),
            ))
          ) {
            diagnostics.push({
              name: owned.name,
              reason:
                "Source continuity could not be established; the catalog name may belong to a different original source, and explicit reassociation is required before updating. The installed snapshot is preserved.",
            });
            continue;
          }
          const local = before.local.find((value) => value.entry.name === owned.name);
          if (local?.state !== "current") {
            continue;
          }
          if (contextEntryNeedsUpdate(owned, available.entry)) {
            candidates.push(available);
          }
        }
        if (options.mode === "sync") {
          for (const owned of before.registry.skills) {
            if (
              !loaded.skills.some((available) => available.entry.name === owned.name) &&
              !diagnostics.some((diagnostic) => diagnostic.name === owned.name)
            ) {
              diagnostics.push({
                name: owned.name,
                reason:
                  owned.catalog === "registry"
                    ? "Source continuity could not be established; explicit reassociation is required before updating. The installed context is preserved."
                    : "Recorded source is retired or unavailable in this catalog; installed context is preserved.",
              });
            }
          }
        }
        const removable =
          options.mode === "remove"
            ? before.local.flatMap((local) => (local.state === "current" ? [local.entry] : []))
            : [];
        const availableNames = new Set(
          options.mode === "remove"
            ? removable.map((entry) => entry.name)
            : candidates.map((skill) => skill.entry.name),
        );
        const isSkillName = Schema.is(ProjectSkillNameSchema);
        const plan = (names: ReadonlyArray<string>) =>
          Effect.gen(function* () {
            const selected = new Set<ProjectSkillRegistryEntry["name"]>();
            for (const name of names) {
              if (!isSkillName(name) || !availableNames.has(name) || selected.has(name)) {
                return yield* ProjectContextDesiredSetInvalidError.make({
                  reason: `Project skill '${name}' is not an eligible unique ${options.mode} selection.`,
                  skillName: name,
                });
              }
              selected.add(name);
            }
            return planProjectContext({
              mode: options.mode,
              eligibleSkills: candidates.map((skill) => skill.entry),
              selectedSkillNames: [...selected],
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
          const selected = selectedPlan.steps.filter((step) => step._tag !== "Noop");
          if (selected.length === 0) {
            return { plan: selectedPlan, registry: before.registry, target: before.target };
          }
          if (options.mode === "remove") {
            const changes: ReadonlyArray<ProjectContextChange> = selected.flatMap((step) =>
              step._tag === "Delete" ? [{ kind: "remove", entry: step.skill }] : [],
            );
            const registry = yield* state.apply(before, changes);
            return { plan: selectedPlan, registry, target: before.target };
          }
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
              if (step._tag === "Delete") {
                continue;
              }
              const available = candidates.find((skill) => skill.entry.name === step.skill.name);
              if (available === undefined) {
                return yield* ProjectContextApplicationError.make({
                  operation: "capture toolbox",
                  path: step.skill.name,
                  reason: "Selected catalog item is unavailable.",
                  partialState: false,
                });
              }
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
            ) {
              return yield* ProjectContextApplicationError.make({
                operation: "clean staging",
                path: parent,
                partialState: true,
                reason: "Private staging identity changed; preserve it for manual inspection.",
              });
            }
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
        const prepared = {
          apply,
          currentSkills:
            options.mode === "remove"
              ? removable.map((entry): ProjectContextSelectableSkill => ({
                  ...entry,
                  category: "owned",
                  sourceLabel: contextSourceLabel(entry),
                  comparison: { kind: "remove" },
                }))
              : candidates.map((skill): ProjectContextSelectableSkill => {
                  const previous = before.registry.skills.find(
                    (entry) => entry.name === skill.entry.name,
                  );
                  return {
                    ...skill.entry,
                    category: skill.category,
                    sourceLabel: skill.sourceLabel,
                    comparison:
                      previous === undefined
                        ? { kind: "new" }
                        : { kind: "update", current: previous.snapshot },
                  };
                }),
          diagnostics,
          plan,
          preview,
          registry: before.registry,
          target: before.target,
        };
        return options.mode === "remove"
          ? { ...prepared, mode: "remove", source: { kind: "installed" } }
          : { ...prepared, mode: options.mode, source: options.catalog };
      });
      return ProjectContextSync.of({ preflight });
    }),
  ).pipe(Layer.provide(Layer.mergeAll(ProjectContextCatalog.layer, ProjectContextState.layer)));
}
