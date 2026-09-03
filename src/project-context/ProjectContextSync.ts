import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { Context, Effect, Layer, Runtime, Schema } from "effect";

import { replaceFile } from "../persistence/SchemaJsonFile";
import { SourceWorkspace } from "../source/SourceWorkspace";
import { ProjectContextCatalog } from "./ProjectContextCatalog";
import { planProjectContext } from "./ProjectContextPlan";
import {
  decodeProjectContextRegistry,
  encodeProjectContextRegistry,
} from "./ProjectContextRegistry";
import { updateProjectContextRouting } from "./ProjectContextRouting";
import { resolveProjectContextTarget } from "./ProjectContextTarget";

type NormalizedSource = import("../source/Source").NormalizedSource;
type ProjectContextCatalogSkill = import("./ProjectContextCatalog").ProjectContextCatalogSkill;
type ProjectContextToolboxEntry = import("./ProjectContextCatalog").ProjectContextToolboxEntry;
type ProjectContextPlan = import("./ProjectContextPlan").ProjectContextPlan;
type ProjectContextPlanStep = import("./ProjectContextPlan").ProjectContextPlanStep;
type ProjectContextRegistry = import("./ProjectContextRegistry").ProjectContextRegistry;
type ProjectSkillRegistryEntry = import("./ProjectContextRegistry").ProjectSkillRegistryEntry;
type ProjectContextTarget = import("./ProjectContextTarget").ProjectContextTarget;
type PlatformError = import("effect/PlatformError").PlatformError;
type SourceStageEffect = ReturnType<SourceWorkspace["Service"]["stage"]>;
type SourceStageError = Effect.Error<SourceStageEffect>;

export type ProjectContextSelectableSkill = ProjectSkillRegistryEntry &
  (
    | { readonly category: string; readonly retired: false }
    | { readonly category: "retired"; readonly retired: true }
  );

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
  readonly apply: (
    desiredSkillNames: ReadonlyArray<string>,
  ) => Effect.Effect<
    ProjectContextApplyReceipt,
    ProjectContextApplicationError | ProjectContextDesiredSetInvalidError
  >;
  readonly currentSkills: ReadonlyArray<ProjectContextSelectableSkill>;
  readonly plan: (
    desiredSkillNames: ReadonlyArray<string>,
  ) => Effect.Effect<ProjectContextPlan, ProjectContextDesiredSetInvalidError>;
  readonly preview: (
    desiredSkillNames: ReadonlyArray<string>,
  ) => Effect.Effect<
    ProjectContextSyncPreview,
    ProjectContextApplicationError | ProjectContextDesiredSetInvalidError
  >;
  readonly registry: ProjectContextRegistry;
  readonly retiredSkills: ReadonlyArray<ProjectContextSelectableSkill>;
  readonly source: NormalizedSource;
  readonly target: ProjectContextTarget;
}

export class ProjectContextPreflightError extends Schema.TaggedError<ProjectContextPreflightError>()(
  "ProjectContextPreflightError",
  {
    operation: Schema.String,
    path: Schema.String,
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class ProjectContextDesiredSetInvalidError extends Schema.TaggedError<ProjectContextDesiredSetInvalidError>()(
  "ProjectContextDesiredSetInvalidError",
  {
    reason: Schema.String,
    skillName: Schema.optional(Schema.String),
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class ProjectContextApplicationError extends Schema.TaggedError<ProjectContextApplicationError>()(
  "ProjectContextApplicationError",
  {
    operation: Schema.String,
    partialState: Schema.Boolean,
    path: Schema.String,
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

const compareCodePoints = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const platformReason = (error: PlatformError): string => error.reason.message;

const sourceErrorReason = (error: SourceStageError): string =>
  error._tag === "PlatformError"
    ? error.reason.message
    : error._tag === "DiscoveryRootNotFoundError"
      ? "Discovery root was not found."
      : error._tag === "MissingHomeDirectoryError"
        ? error.message
        : error.reason;

const sourceErrorPath = (error: SourceStageError, source: string): string =>
  error._tag === "DiscoveryRootNotFoundError" ? error.path : source;

const preflightError = (
  operation: string,
  path: string,
  reason: string,
): ProjectContextPreflightError => ProjectContextPreflightError.make({ operation, path, reason });

const applicationError = (
  operation: string,
  path: string,
  reason: string,
  partialState = true,
): ProjectContextApplicationError =>
  ProjectContextApplicationError.make({ operation, partialState, path, reason });

const makeSelectableCurrent = (
  skill: ProjectContextCatalogSkill,
): ProjectContextSelectableSkill => ({
  ...skill.entry,
  category: skill.category,
  retired: false,
});

const makeSelectableRetired = (
  skill: ProjectSkillRegistryEntry,
): ProjectContextSelectableSkill => ({
  ...skill,
  category: "retired",
  retired: true,
});

const registryForPlanning = (
  registry: ProjectContextRegistry,
  localDigests: ReadonlyMap<string, string>,
): ProjectContextRegistry => ({
  ...registry,
  skills: registry.skills.map((skill) => ({
    ...skill,
    sourceDigest: localDigests.get(skill.name) ?? skill.sourceDigest,
  })),
});

const validateDesiredNames = (
  availableNames: ReadonlySet<string>,
  desiredSkillNames: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<string>, ProjectContextDesiredSetInvalidError> => {
  const duplicate = desiredSkillNames.find(
    (name, index) => desiredSkillNames.indexOf(name) !== index,
  );
  if (duplicate !== undefined) {
    return Effect.fail(
      ProjectContextDesiredSetInvalidError.make({
        reason: `Desired project skill '${duplicate}' was selected more than once.`,
        skillName: duplicate,
      }),
    );
  }

  const unknown = desiredSkillNames.find((name) => !availableNames.has(name));
  return unknown === undefined
    ? Effect.succeed(desiredSkillNames.toSorted(compareCodePoints))
    : Effect.fail(
        ProjectContextDesiredSetInvalidError.make({
          reason: `Project skill '${unknown}' is not current or retainable.`,
          skillName: unknown,
        }),
      );
};

export class ProjectContextSync extends Context.Service<
  ProjectContextSync,
  {
    readonly preflight: (options: {
      readonly invocationWorkingDirectory: string;
      readonly requestedTarget?: string;
      readonly source: string;
    }) => Effect.Effect<
      PreparedProjectContextSync,
      ProjectContextPreflightError,
      import("effect/Scope").Scope
    >;
  }
>()("@urban/dotai/project-context/ProjectContextSync") {
  static readonly layer = Layer.effect(
    ProjectContextSync,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const sourceWorkspace = yield* SourceWorkspace;
      const catalog = yield* ProjectContextCatalog;

      const validateOwnedFilePath = Effect.fnUntraced(function* (
        target: ProjectContextTarget,
        filePath: string,
        operation: string,
      ): Effect.fn.Return<void, ProjectContextPreflightError> {
        const canonicalTarget = yield* fileSystem
          .realPath(target.rootPath)
          .pipe(
            Effect.mapError((error) =>
              preflightError("inspect target", target.rootPath, platformReason(error)),
            ),
          );
        const canonicalFile = yield* fileSystem
          .realPath(filePath)
          .pipe(
            Effect.mapError((error) => preflightError(operation, filePath, platformReason(error))),
          );
        const expectedCanonicalFile = path.join(
          canonicalTarget,
          path.relative(target.rootPath, filePath),
        );

        if (canonicalFile !== expectedCanonicalFile) {
          return yield* preflightError(
            operation,
            filePath,
            "Owned project context paths cannot contain symbolic links.",
          );
        }
      });

      const readRegistry = Effect.fnUntraced(function* (
        target: ProjectContextTarget,
        source: NormalizedSource,
      ): Effect.fn.Return<
        { readonly encoded?: string; readonly registry: ProjectContextRegistry },
        ProjectContextPreflightError
      > {
        const exists = yield* fileSystem
          .exists(target.registryPath)
          .pipe(
            Effect.mapError((error) =>
              preflightError("inspect registry", target.registryPath, platformReason(error)),
            ),
          );
        if (!exists) {
          return { registry: { skills: [], source, version: 1 } };
        }

        const info = yield* fileSystem
          .stat(target.registryPath)
          .pipe(
            Effect.mapError((error) =>
              preflightError("inspect registry", target.registryPath, platformReason(error)),
            ),
          );
        if (info.type !== "File") {
          return yield* preflightError(
            "inspect registry",
            target.registryPath,
            "Expected a regular registry file.",
          );
        }
        yield* validateOwnedFilePath(target, target.registryPath, "inspect registry");

        const encoded = yield* fileSystem
          .readFileString(target.registryPath)
          .pipe(
            Effect.mapError((error) =>
              preflightError("read registry", target.registryPath, platformReason(error)),
            ),
          );
        const registry = yield* decodeProjectContextRegistry(encoded).pipe(
          Effect.mapError((error) =>
            preflightError("decode registry", target.registryPath, error.reason),
          ),
        );

        return { encoded, registry };
      });

      const readRouting = Effect.fnUntraced(function* (
        target: ProjectContextTarget,
      ): Effect.fn.Return<string, ProjectContextPreflightError> {
        const exists = yield* fileSystem
          .exists(target.routingPath)
          .pipe(
            Effect.mapError((error) =>
              preflightError("inspect routing", target.routingPath, platformReason(error)),
            ),
          );
        if (!exists) {
          return "";
        }

        const info = yield* fileSystem
          .stat(target.routingPath)
          .pipe(
            Effect.mapError((error) =>
              preflightError("inspect routing", target.routingPath, platformReason(error)),
            ),
          );
        if (info.type !== "File") {
          return yield* preflightError(
            "inspect routing",
            target.routingPath,
            "Expected AGENTS.md to be a regular file.",
          );
        }
        yield* validateOwnedFilePath(target, target.routingPath, "inspect routing");

        return yield* fileSystem
          .readFileString(target.routingPath)
          .pipe(
            Effect.mapError((error) =>
              preflightError("read routing", target.routingPath, platformReason(error)),
            ),
          );
      });

      const writeToolbox = Effect.fnUntraced(function* (
        stagingPath: string,
        toolbox: ReadonlyArray<ProjectContextToolboxEntry>,
      ): Effect.fn.Return<void, ProjectContextApplicationError> {
        yield* fileSystem
          .makeDirectory(stagingPath, { recursive: true })
          .pipe(
            Effect.mapError((error) =>
              applicationError("stage toolbox directory", stagingPath, platformReason(error)),
            ),
          );

        for (const entry of toolbox) {
          const destination = path.join(stagingPath, ...entry.path.split("/"));
          if (entry._tag === "Directory") {
            yield* fileSystem
              .makeDirectory(destination, { recursive: true })
              .pipe(
                Effect.mapError((error) =>
                  applicationError("stage toolbox directory", destination, platformReason(error)),
                ),
              );
            continue;
          }

          yield* fileSystem
            .makeDirectory(path.dirname(destination), { recursive: true })
            .pipe(
              Effect.mapError((error) =>
                applicationError(
                  "stage toolbox directory",
                  path.dirname(destination),
                  platformReason(error),
                ),
              ),
            );
          yield* fileSystem
            .writeFile(destination, entry.content, { mode: entry.mode })
            .pipe(
              Effect.mapError((error) =>
                applicationError("stage toolbox file", destination, platformReason(error)),
              ),
            );
          yield* fileSystem
            .chmod(destination, entry.mode)
            .pipe(
              Effect.mapError((error) =>
                applicationError("preserve toolbox file mode", destination, platformReason(error)),
              ),
            );
        }
      });

      const preflight = Effect.fnUntraced(function* (options: {
        readonly invocationWorkingDirectory: string;
        readonly requestedTarget?: string;
        readonly source: string;
      }): Effect.fn.Return<
        PreparedProjectContextSync,
        ProjectContextPreflightError,
        import("effect/Scope").Scope
      > {
        const target = resolveProjectContextTarget({
          invocationWorkingDirectory: options.invocationWorkingDirectory,
          path,
          ...(options.requestedTarget === undefined
            ? {}
            : { requestedTarget: options.requestedTarget }),
        });
        const targetExists = yield* fileSystem
          .exists(target.rootPath)
          .pipe(
            Effect.mapError((error) =>
              preflightError("inspect target", target.rootPath, platformReason(error)),
            ),
          );
        if (!targetExists) {
          return yield* preflightError("inspect target", target.rootPath, "Target does not exist.");
        }
        const targetInfo = yield* fileSystem
          .stat(target.rootPath)
          .pipe(
            Effect.mapError((error) =>
              preflightError("inspect target", target.rootPath, platformReason(error)),
            ),
          );
        if (targetInfo.type !== "Directory") {
          return yield* preflightError(
            "inspect target",
            target.rootPath,
            "Target is not a directory.",
          );
        }

        const stagedSource = yield* sourceWorkspace
          .stage(options.source)
          .pipe(
            Effect.mapError((error) =>
              preflightError(
                "stage source",
                sourceErrorPath(error, options.source),
                sourceErrorReason(error),
              ),
            ),
          );
        const currentCatalog = yield* catalog
          .discover(stagedSource.selectionPath)
          .pipe(
            Effect.mapError((error) =>
              error._tag === "PlatformError"
                ? preflightError(
                    "validate source catalog",
                    stagedSource.selectionPath,
                    platformReason(error),
                  )
                : preflightError("validate source catalog", error.path, error.reason),
            ),
          );
        const currentByName = new Map(currentCatalog.map((skill) => [skill.entry.name, skill]));
        const registryState = yield* readRegistry(target, stagedSource.normalizedSource);
        const managedNames = new Set(registryState.registry.skills.map((skill) => skill.name));

        for (const skill of currentCatalog) {
          if (managedNames.has(skill.entry.name)) {
            continue;
          }
          const destination = path.join(target.skillsPath, skill.entry.name);
          const collision = yield* fileSystem
            .exists(destination)
            .pipe(
              Effect.mapError((error) =>
                preflightError("inspect destination", destination, platformReason(error)),
              ),
            );
          if (collision) {
            return yield* preflightError(
              "inspect destination",
              destination,
              `Unmanaged destination collision for project skill '${skill.entry.name}'.`,
            );
          }
        }

        const localDigests = new Map<string, string>();
        const retiredSkills: Array<ProjectSkillRegistryEntry> = [];
        for (const managed of registryState.registry.skills) {
          const destination = path.join(target.skillsPath, managed.name);
          const exists = yield* fileSystem
            .exists(destination)
            .pipe(
              Effect.mapError((error) =>
                preflightError("inspect managed toolbox", destination, platformReason(error)),
              ),
            );
          const isRetired = !currentByName.has(managed.name);
          if (!exists) {
            if (isRetired) {
              continue;
            }
            localDigests.set(managed.name, `sha256:${"0".repeat(64)}`);
            continue;
          }

          const expectedCanonical = path.join(
            yield* fileSystem
              .realPath(target.rootPath)
              .pipe(
                Effect.mapError((error) =>
                  preflightError("inspect target", target.rootPath, platformReason(error)),
                ),
              ),
            ".agents",
            "context",
            "project-skills",
            managed.name,
          );
          const canonicalDestination = yield* fileSystem
            .realPath(destination)
            .pipe(
              Effect.mapError((error) =>
                preflightError("inspect managed toolbox", destination, platformReason(error)),
              ),
            );
          if (canonicalDestination !== expectedCanonical) {
            return yield* preflightError(
              "inspect managed toolbox",
              destination,
              "Managed toolbox paths cannot contain symbolic links.",
            );
          }

          const toolbox = yield* catalog
            .readToolbox(destination)
            .pipe(
              Effect.mapError((error) =>
                error._tag === "PlatformError"
                  ? preflightError("inspect managed toolbox", destination, platformReason(error))
                  : preflightError("inspect managed toolbox", error.path, error.reason),
              ),
            );
          const localDigest = yield* catalog
            .digestToolbox(toolbox)
            .pipe(
              Effect.mapError((error) =>
                preflightError(
                  "inspect managed toolbox",
                  destination,
                  error._tag === "PlatformError" ? platformReason(error) : error.reason,
                ),
              ),
            );
          localDigests.set(managed.name, localDigest);
          if (isRetired) {
            if (localDigest === managed.sourceDigest) {
              retiredSkills.push(managed);
            }
          }
        }

        const routingContent = yield* readRouting(target);
        yield* updateProjectContextRouting(routingContent, registryState.registry.skills).pipe(
          Effect.mapError((error) =>
            preflightError("validate routing", target.routingPath, error.reason),
          ),
        );

        const currentSkills = currentCatalog.map(makeSelectableCurrent);
        const selectableRetired = retiredSkills
          .toSorted((left, right) => compareCodePoints(left.name, right.name))
          .map(makeSelectableRetired);
        const availableNames = new Set([
          ...currentSkills.map((skill) => skill.name),
          ...selectableRetired.map((skill) => skill.name),
        ]);
        const planningRegistry = registryForPlanning(registryState.registry, localDigests);

        const plan = (desiredSkillNames: ReadonlyArray<string>) =>
          validateDesiredNames(availableNames, desiredSkillNames).pipe(
            Effect.map((validatedNames) =>
              planProjectContext({
                currentSkills: currentCatalog.map((skill) => skill.entry),
                desiredSkillNames: validatedNames,
                registry: planningRegistry,
                source: stagedSource.normalizedSource,
              }),
            ),
          );

        const prepareDesiredState = Effect.fnUntraced(function* (
          desiredSkillNames: ReadonlyArray<string>,
        ) {
          const synchronizationPlan = yield* plan(desiredSkillNames);
          const selectedEntries = synchronizationPlan.steps.flatMap((step) =>
            step._tag === "Delete" ? [] : [step.skill],
          );
          const registry: ProjectContextRegistry = {
            skills: selectedEntries,
            source: stagedSource.normalizedSource,
            version: 1,
          };
          const routing = yield* updateProjectContextRouting(routingContent, selectedEntries).pipe(
            Effect.mapError((error) =>
              applicationError("render routing", target.routingPath, error.reason, false),
            ),
          );
          const encodedRegistry = yield* encodeProjectContextRegistry(registry).pipe(
            Effect.mapError((error) =>
              applicationError("encode registry", target.registryPath, error.reason, false),
            ),
          );
          const bodySteps = synchronizationPlan.steps.filter(
            (step) => step._tag === "Add" || step._tag === "Replace" || step._tag === "Delete",
          );
          const routingChanged = routing !== routingContent;
          const registryChanged = encodedRegistry !== registryState.encoded;

          return {
            bodySteps,
            encodedRegistry,
            noOp: bodySteps.length === 0 && !routingChanged && !registryChanged,
            registry,
            registryChanged,
            routing,
            routingChanged,
            synchronizationPlan,
          };
        });

        const preview = (desiredSkillNames: ReadonlyArray<string>) =>
          prepareDesiredState(desiredSkillNames).pipe(
            Effect.map(
              (state): ProjectContextSyncPreview => ({
                noOp: state.noOp,
                plan: state.synchronizationPlan,
              }),
            ),
          );

        const apply = Effect.fnUntraced(function* (
          desiredSkillNames: ReadonlyArray<string>,
        ): Effect.fn.Return<
          ProjectContextApplyReceipt,
          ProjectContextApplicationError | ProjectContextDesiredSetInvalidError
        > {
          const state = yield* prepareDesiredState(desiredSkillNames);
          const {
            bodySteps,
            encodedRegistry,
            registry,
            registryChanged,
            routing,
            routingChanged,
            synchronizationPlan,
          } = state;

          if (state.noOp) {
            return { plan: synchronizationPlan, registry, target };
          }

          yield* Effect.scoped(
            Effect.gen(function* () {
              const contextPath = path.dirname(target.skillsPath);
              yield* fileSystem
                .makeDirectory(contextPath, { recursive: true })
                .pipe(
                  Effect.mapError((error) =>
                    applicationError(
                      "create context directory",
                      contextPath,
                      platformReason(error),
                    ),
                  ),
                );
              const stagingRoot = yield* fileSystem
                .makeTempDirectoryScoped({
                  directory: contextPath,
                  prefix: ".project-skills-",
                })
                .pipe(
                  Effect.mapError((error) =>
                    applicationError(
                      "create staging directory",
                      contextPath,
                      platformReason(error),
                    ),
                  ),
                );
              const currentBodySteps = bodySteps.filter(
                (
                  step,
                ): step is Extract<ProjectContextPlanStep, { readonly _tag: "Add" | "Replace" }> =>
                  step._tag === "Add" || step._tag === "Replace",
              );

              for (const step of currentBodySteps) {
                const current = currentByName.get(step.skill.name);
                if (current === undefined) {
                  return yield* applicationError(
                    "stage toolbox",
                    step.skill.name,
                    "Current toolbox snapshot is unavailable.",
                  );
                }
                yield* writeToolbox(path.join(stagingRoot, step.skill.name), current.toolbox);
              }

              yield* fileSystem
                .makeDirectory(target.skillsPath, { recursive: true })
                .pipe(
                  Effect.mapError((error) =>
                    applicationError(
                      "create project skills directory",
                      target.skillsPath,
                      platformReason(error),
                    ),
                  ),
                );
              for (const step of bodySteps) {
                const destination = path.join(target.skillsPath, step.skill.name);
                if (step._tag === "Delete") {
                  yield* fileSystem
                    .remove(destination, { force: true, recursive: true })
                    .pipe(
                      Effect.mapError((error) =>
                        applicationError(
                          "delete managed toolbox",
                          destination,
                          platformReason(error),
                        ),
                      ),
                    );
                  continue;
                }

                const destinationExists = yield* fileSystem
                  .exists(destination)
                  .pipe(
                    Effect.mapError((error) =>
                      applicationError("inspect destination", destination, platformReason(error)),
                    ),
                  );
                if (step._tag === "Add" && destinationExists) {
                  return yield* applicationError(
                    "install toolbox",
                    destination,
                    `Unmanaged destination collision for project skill '${step.skill.name}'.`,
                  );
                }
                if (destinationExists) {
                  yield* fileSystem
                    .remove(destination, { force: true, recursive: true })
                    .pipe(
                      Effect.mapError((error) =>
                        applicationError(
                          "replace managed toolbox",
                          destination,
                          platformReason(error),
                        ),
                      ),
                    );
                }
                yield* fileSystem
                  .rename(path.join(stagingRoot, step.skill.name), destination)
                  .pipe(
                    Effect.mapError((error) =>
                      applicationError("install toolbox", destination, platformReason(error)),
                    ),
                  );
              }

              if (routingChanged) {
                yield* replaceFile({
                  contents: routing,
                  filePath: target.routingPath,
                  fileSystem,
                }).pipe(
                  Effect.mapError((error) =>
                    applicationError("write routing", target.routingPath, platformReason(error)),
                  ),
                );
              }

              if (registryChanged) {
                yield* replaceFile({
                  contents: encodedRegistry,
                  filePath: target.registryPath,
                  fileSystem,
                }).pipe(
                  Effect.mapError((error) =>
                    applicationError("write registry", target.registryPath, platformReason(error)),
                  ),
                );
              }
            }),
          );

          return { plan: synchronizationPlan, registry, target };
        });

        return {
          apply,
          currentSkills,
          plan,
          preview,
          registry: registryState.registry,
          retiredSkills: selectableRetired,
          source: stagedSource.normalizedSource,
          target,
        };
      });

      return ProjectContextSync.of({ preflight });
    }),
  ).pipe(Layer.provide(ProjectContextCatalog.layer));
}
