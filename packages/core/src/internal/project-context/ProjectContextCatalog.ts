import { Context, Effect, FileSystem, Layer, Path, Schema } from "effect";
import { PathEvidence } from "../filesystem/PathEvidence";
import { Registry } from "../registry/Registry";
import { decodeAgentSkillManifest } from "../source/AgentSkillManifest";
import { skillOriginFromStage, SnapshotSchema, sameOrigin } from "../source/SkillSnapshot";
import { SourceWorkspace } from "../source/SourceWorkspace";
import { sameDigest, Toolbox } from "../toolbox/Toolbox";
import {
  ProjectSkillDescriptionSchema,
  ProjectSkillNameSchema,
  ProjectSkillRegistryEntrySchema,
} from "./ProjectContextRegistry";

type ProjectSkillRegistryEntry = import("./ProjectContextRegistry").ProjectSkillRegistryEntry;
type CatalogLoadResult = import("effect/Result").Result<
  ProjectContextCatalogResult,
  ProjectContextCatalogInvalidError
>;
type Scope = import("effect/Scope").Scope;
export type ProjectContextCatalogInput = import("../../ProjectContext").ContextCatalog;
export interface ProjectContextCatalogSkill {
  readonly category: string;
  readonly entry: ProjectSkillRegistryEntry;
  readonly internal: boolean;
  readonly sourceLabel: string;
  readonly capture: (
    parent: string,
  ) => Effect.Effect<
    { readonly path: string; readonly entry: ProjectSkillRegistryEntry },
    ProjectContextCatalogInvalidError
  >;
}
const compareContextCatalogSkills = (
  left: ProjectContextCatalogSkill,
  right: ProjectContextCatalogSkill,
): number =>
  Number(left.entry.draft) - Number(right.entry.draft) ||
  (left.category < right.category ? -1 : left.category > right.category ? 1 : 0) ||
  (left.entry.name < right.entry.name ? -1 : left.entry.name > right.entry.name ? 1 : 0);
export interface ProjectContextCatalogResult {
  readonly skills: ReadonlyArray<ProjectContextCatalogSkill>;
  readonly diagnostics: ReadonlyArray<{ readonly name: string; readonly reason: string }>;
}
export type ProjectContextSourceObservation =
  | {
      readonly state: "available";
      readonly name: string;
      readonly entry: ProjectSkillRegistryEntry;
    }
  | { readonly state: "retired"; readonly name: string; readonly reason: string }
  | { readonly state: "unavailable"; readonly name: string; readonly reason: string }
  | { readonly state: "identity-conflict"; readonly name: string; readonly reason: string }
  | { readonly state: "unverified"; readonly name: string; readonly reason: string };
export const contextSourceLabel = (entry: ProjectSkillRegistryEntry): string =>
  (entry.catalog === "registry" ? "registry · " : "direct · ") +
  (entry.snapshot.kind === "local"
    ? "live local · " + entry.snapshot.path
    : (entry.catalog === "registry" ? "managed Git · " : "Git · ") + entry.snapshot.url);
export class ProjectContextCatalogInvalidError extends Schema.TaggedError<
  ProjectContextCatalogInvalidError,
  { readonly brand: unique symbol }
>()("ProjectContextCatalogInvalidError", { path: Schema.String, reason: Schema.String }) {}

export class ProjectContextCatalog extends Context.Service<
  ProjectContextCatalog,
  {
    readonly matchesSource: (
      recorded: ProjectSkillRegistryEntry,
      available: ProjectSkillRegistryEntry,
    ) => Effect.Effect<boolean, ProjectContextCatalogInvalidError>;
    readonly load: (
      input: ProjectContextCatalogInput,
    ) => Effect.Effect<ProjectContextCatalogResult, ProjectContextCatalogInvalidError, Scope>;
    readonly observe: (
      entries: ReadonlyArray<ProjectSkillRegistryEntry>,
    ) => Effect.Effect<ReadonlyArray<ProjectContextSourceObservation>, never, Scope>;
  }
>()("@urban/dotai-core/internal/project-context/ProjectContextCatalog") {
  static readonly layer = Layer.effect(
    ProjectContextCatalog,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const evidence = yield* PathEvidence;
      const toolbox = yield* Toolbox;
      const workspace = yield* SourceWorkspace;
      const registry = yield* Registry;
      const matchesSource = (
        recorded: ProjectSkillRegistryEntry,
        available: ProjectSkillRegistryEntry,
      ) =>
        recorded.catalog === "registry" && available.catalog === "registry"
          ? registry.matchesSource(recorded.name, recorded.snapshot).pipe(
              Effect.mapError((error) =>
                ProjectContextCatalogInvalidError.make({
                  path: recorded.name,
                  reason: String(error),
                }),
              ),
            )
          : Effect.succeed(sameOrigin(recorded.snapshot, available.snapshot));
      const load = Effect.fnUntraced(function* (
        input: ProjectContextCatalogInput,
      ): Effect.fn.Return<ProjectContextCatalogResult, ProjectContextCatalogInvalidError, Scope> {
        if (input.kind === "registry") {
          const statuses = yield* registry
            .status()
            .pipe(
              Effect.mapError((error) =>
                ProjectContextCatalogInvalidError.make({ path: "registry", reason: String(error) }),
              ),
            );
          const skills: Array<ProjectContextCatalogSkill> = [];
          const diagnostics: Array<{ readonly name: string; readonly reason: string }> = [];
          for (const status of statuses) {
            if (status.state === "unavailable") {
              diagnostics.push({ name: status.name, reason: status.reason });
              continue;
            }
            const skill = status.skill;
            const decoded = yield* Schema.decodeEffect(ProjectSkillRegistryEntrySchema)({
              name: skill.name,
              description: skill.description,
              draft: skill.draft,
              catalog: "registry",
              snapshot: skill.snapshot,
            }).pipe(Effect.result);
            if (decoded._tag === "Failure") {
              diagnostics.push({ name: skill.name, reason: decoded.failure.message });
              continue;
            }
            const entry = decoded.success;
            skills.push({
              entry,
              category: skill.category,
              internal: skill.internal,
              sourceLabel: contextSourceLabel(entry),
              capture: (parent) =>
                registry.capture(skill.name, parent).pipe(
                  Effect.flatMap((captured) =>
                    sameOrigin(captured.skill.snapshot, entry.snapshot) &&
                    sameDigest(captured.skill.snapshot.digest, entry.snapshot.digest)
                      ? Effect.succeed({
                          path: captured.path,
                          entry: { ...entry, snapshot: captured.skill.snapshot },
                        })
                      : Effect.fail(
                          ProjectContextCatalogInvalidError.make({
                            path: skill.name,
                            reason:
                              "Registered content changed after selection; review a fresh preview before retrying.",
                          }),
                        ),
                  ),
                  Effect.mapError((error) =>
                    error._tag === "ProjectContextCatalogInvalidError"
                      ? error
                      : ProjectContextCatalogInvalidError.make({
                          path: skill.name,
                          reason: String(error),
                        }),
                  ),
                ),
            });
          }
          return { skills: skills.toSorted(compareContextCatalogSkills), diagnostics };
        }
        const staged = yield* workspace
          .stage(input.source)
          .pipe(
            Effect.mapError((error) =>
              ProjectContextCatalogInvalidError.make({ path: input.source, reason: String(error) }),
            ),
          );
        const selectionRoot = yield* fs.realPath(staged.selectionPath).pipe(
          Effect.mapError((error) =>
            ProjectContextCatalogInvalidError.make({
              path: staged.selectionPath,
              reason: String(error),
            }),
          ),
        );
        const discover = Effect.fnUntraced(function* (
          directory: string,
        ): Effect.fn.Return<ReadonlyArray<string>, ProjectContextCatalogInvalidError> {
          const info = yield* evidence
            .inspect(directory)
            .pipe(
              Effect.mapError((error) =>
                ProjectContextCatalogInvalidError.make({ path: directory, reason: String(error) }),
              ),
            );
          if (
            !info.isDirectory() ||
            (yield* fs.realPath(directory).pipe(
              Effect.mapError((error) =>
                ProjectContextCatalogInvalidError.make({
                  path: directory,
                  reason: String(error),
                }),
              ),
            )) !== directory
          )
            return yield* ProjectContextCatalogInvalidError.make({
              path: directory,
              reason: "Source catalog directories must not traverse symlinks.",
            });
          const roots: Array<string> = [];
          if (
            yield* fs.exists(path.join(directory, "SKILL.md")).pipe(
              Effect.mapError((error) =>
                ProjectContextCatalogInvalidError.make({
                  path: directory,
                  reason: String(error),
                }),
              ),
            )
          )
            roots.push(directory);
          for (const name of yield* fs
            .readDirectory(directory)
            .pipe(
              Effect.mapError((error) =>
                ProjectContextCatalogInvalidError.make({ path: directory, reason: String(error) }),
              ),
            )) {
            if (name.startsWith(".")) continue;
            const candidate = path.join(directory, name);
            const info = yield* evidence.inspect(candidate).pipe(
              Effect.mapError((error) =>
                ProjectContextCatalogInvalidError.make({
                  path: candidate,
                  reason: String(error),
                }),
              ),
            );
            if (info.isSymbolicLink()) continue;
            if (info.isDirectory()) roots.push(...(yield* discover(candidate)));
          }
          return roots;
        });
        const roots = yield* discover(selectionRoot);
        const skills: Array<ProjectContextCatalogSkill> = [];
        const diagnostics: Array<{ readonly name: string; readonly reason: string }> = [];
        for (const root of roots) {
          const inspected = yield* Effect.gen(function* () {
            const manifest = yield* decodeAgentSkillManifest(
              yield* fs.readFileString(path.join(root, "SKILL.md")),
            );
            yield* Schema.decodeEffect(ProjectSkillNameSchema)(manifest.name);
            yield* Schema.decodeEffect(ProjectSkillDescriptionSchema)(manifest.description);
            const originalDirectory =
              root === selectionRoot &&
              staged.normalizedSource._tag === "GitSource" &&
              staged.normalizedSource.subpath === undefined
                ? staged.normalizedSource.URL.replace(/\/$/u, "")
                    .split("/")
                    .at(-1)
                    ?.replace(/\.git$/u, "")
                : path.basename(root);
            if (manifest.name !== originalDirectory)
              return yield* ProjectContextCatalogInvalidError.make({
                path: root,
                reason: "Skill name must match its source directory.",
              });
            const origin = yield* skillOriginFromStage(staged, root, manifest.name).pipe(
              Effect.provideService(FileSystem.FileSystem, fs),
              Effect.provideService(Path.Path, path),
            );
            const digest = yield* toolbox.digest(root);
            const commit = "commit" in staged ? staged.commit : undefined;
            if (origin.kind === "git" && commit === undefined)
              return yield* ProjectContextCatalogInvalidError.make({
                path: root,
                reason: "Git source lacks verified commit provenance.",
              });
            let snapshot: import("../source/SkillSnapshot").SkillSnapshot;
            if (origin.kind === "local") snapshot = SnapshotSchema.make({ ...origin, digest });
            else {
              if (commit === undefined)
                return yield* ProjectContextCatalogInvalidError.make({
                  path: root,
                  reason: "Git source lacks verified commit provenance.",
                });
              snapshot = SnapshotSchema.make({ ...origin, commit, sourceDigest: digest, digest });
            }
            const segments = path.relative(selectionRoot, root).split(path.sep);
            const skillIndex = segments.lastIndexOf("skills");
            const categories = segments.slice(skillIndex === -1 ? 0 : skillIndex + 1, -1);
            const entry = ProjectSkillRegistryEntrySchema.make({
              name: manifest.name,
              description: manifest.description,
              draft: categories.includes("in-progress"),
              catalog: "source",
              snapshot,
            });
            const skill: ProjectContextCatalogSkill = {
              entry,
              category: categories.find((value) => value !== "in-progress") ?? "uncategorized",
              internal: manifest.metadata.internal,
              sourceLabel: contextSourceLabel(entry),
              capture: (parent) =>
                Effect.gen(function* () {
                  if ((yield* fs.realPath(staged.selectionPath)) !== selectionRoot)
                    return yield* ProjectContextCatalogInvalidError.make({
                      path: root,
                      reason: "Source identity changed before capture.",
                    });
                  if (
                    (yield* fs.realPath(root)) !== root ||
                    !sameOrigin(
                      yield* skillOriginFromStage(staged, root, entry.name).pipe(
                        Effect.provideService(FileSystem.FileSystem, fs),
                        Effect.provideService(Path.Path, path),
                      ),
                      entry.snapshot,
                    )
                  )
                    return yield* ProjectContextCatalogInvalidError.make({
                      path: root,
                      reason: "Recorded source identity changed before capture.",
                    });
                  const capture = yield* toolbox.capture(root, parent);
                  if (
                    (yield* fs.realPath(root)) !== root ||
                    (yield* fs.realPath(staged.selectionPath)) !== selectionRoot
                  )
                    return yield* ProjectContextCatalogInvalidError.make({
                      path: root,
                      reason: "Recorded source identity changed during capture.",
                    });
                  const manifestNow = yield* decodeAgentSkillManifest(
                    yield* fs.readFileString(path.join(capture.path, "SKILL.md")),
                  );
                  if (
                    manifestNow.name !== entry.name ||
                    !sameDigest(capture.digest, entry.snapshot.digest)
                  )
                    return yield* ProjectContextCatalogInvalidError.make({
                      path: root,
                      reason:
                        "Source changed after selection; review a fresh preview before retrying.",
                    });
                  return { path: capture.path, entry };
                }).pipe(
                  Effect.mapError((error) =>
                    error._tag === "ProjectContextCatalogInvalidError"
                      ? error
                      : ProjectContextCatalogInvalidError.make({
                          path: root,
                          reason: String(error),
                        }),
                  ),
                ),
            };
            return skill;
          }).pipe(Effect.result);
          if (inspected._tag === "Failure")
            diagnostics.push({ name: path.basename(root), reason: String(inspected.failure) });
          else skills.push(inspected.success);
        }
        const names = new Set<string>();
        for (const skill of skills) {
          if (names.has(skill.entry.name))
            return yield* ProjectContextCatalogInvalidError.make({
              path: input.source,
              reason: `Duplicate source skill name ${skill.entry.name}.`,
            });
          names.add(skill.entry.name);
        }
        return {
          skills: skills.toSorted(compareContextCatalogSkills),
          diagnostics,
        };
      });
      const observe = Effect.fnUntraced(function* (
        entries: ReadonlyArray<ProjectSkillRegistryEntry>,
      ) {
        const observations: Array<ProjectContextSourceObservation> = [];
        const loaded = new Map<string, CatalogLoadResult>();
        for (const entry of entries) {
          if (entry.catalog === "source" && entry.snapshot.kind === "git") {
            observations.push({
              state: "unverified",
              name: entry.name,
              reason:
                "Direct Git source is not fetched by status. Use explicit context sync --source SOURCE to inspect an available revision; installed snapshot remains readable.",
            });
            continue;
          }
          const key =
            entry.catalog === "source" && entry.snapshot.kind === "local"
              ? entry.snapshot.path
              : "registry";
          let result = loaded.get(key);
          if (result === undefined) {
            result = yield* load(
              entry.catalog === "registry" ? { kind: "registry" } : { kind: "source", source: key },
            ).pipe(Effect.result);
            loaded.set(key, result);
          }
          if (result._tag === "Failure") {
            observations.push({
              state: "unavailable",
              name: entry.name,
              reason: result.failure.reason,
            });
            continue;
          }
          const diagnostic = result.success.diagnostics.find((item) => item.name === entry.name);
          if (diagnostic !== undefined) {
            observations.push({
              state: "unavailable",
              name: entry.name,
              reason: diagnostic.reason,
            });
            continue;
          }
          const available = result.success.skills.find((item) => item.entry.name === entry.name);
          if (available === undefined) {
            observations.push({
              state: "retired",
              name: entry.name,
              reason:
                entry.catalog === "registry"
                  ? "The originating registration is unavailable; explicit reassociation is required before updating. The installed snapshot and route remain owned."
                  : "Recorded skill is absent from its catalog; installed snapshot and route remain owned.",
            });
          } else {
            const continuity = yield* matchesSource(entry, available.entry).pipe(Effect.result);
            if (continuity._tag === "Failure") {
              observations.push({
                state: "unavailable",
                name: entry.name,
                reason: continuity.failure.reason,
              });
            } else if (!continuity.success) {
              observations.push({
                state: "identity-conflict",
                name: entry.name,
                reason:
                  "Source continuity could not be established; the catalog name may belong to a different original source, and explicit reassociation is required before updating. The installed snapshot is preserved.",
              });
            } else {
              observations.push({ state: "available", name: entry.name, entry: available.entry });
            }
          }
        }
        return observations;
      });
      return ProjectContextCatalog.of({ load, observe, matchesSource });
    }),
  );
}
