import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { Context, Crypto, Effect, Layer, Runtime, Schema } from "effect";

import { decodeAgentSkillManifest } from "../source/AgentSkillManifest";
import {
  ProjectSkillDescriptionSchema,
  ProjectSkillNameSchema,
  ProjectSkillRegistryEntrySchema,
  ProjectSkillSourcePathSchema,
} from "./ProjectContextRegistry";
import { digestProjectSkillToolbox } from "./ProjectSkillDigest";

type ProjectSkillRegistryEntry = import("./ProjectContextRegistry").ProjectSkillRegistryEntry;
type ProjectSkillToolboxEntry = import("./ProjectSkillDigest").ProjectSkillToolboxEntry;
type PlatformError = import("effect/PlatformError").PlatformError;

export interface ProjectContextToolboxDirectory {
  readonly _tag: "Directory";
  readonly path: string;
}

export interface ProjectContextToolboxFile {
  readonly _tag: "File";
  readonly content: Uint8Array;
  readonly executable: boolean;
  readonly mode: number;
  readonly path: string;
}

export type ProjectContextToolboxEntry = ProjectContextToolboxDirectory | ProjectContextToolboxFile;

export interface ProjectContextCatalogSkill {
  readonly category: string;
  readonly entry: ProjectSkillRegistryEntry;
  readonly toolbox: ReadonlyArray<ProjectContextToolboxEntry>;
}

export class ProjectContextCatalogInvalidError extends Schema.TaggedError<ProjectContextCatalogInvalidError>()(
  "ProjectContextCatalogInvalidError",
  {
    path: Schema.String,
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

const compareCodePoints = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const invalidCatalog = (
  path: string,
  reason: string,
): Effect.Effect<never, ProjectContextCatalogInvalidError> =>
  Effect.fail(ProjectContextCatalogInvalidError.make({ path, reason }));

const isSafeEntryName = (name: string): boolean =>
  name.length > 0 && name !== "." && name !== ".." && !name.includes("/") && !name.includes("\\");

const toPosixPath = (path: Path.Path, value: string): string =>
  path.sep === "/" ? value : value.split(path.sep).join("/");

const categoryFor = (sourcePath: string): string => {
  const directorySegments = sourcePath.split("/").slice(0, -1);
  const skillsIndex = directorySegments.lastIndexOf("skills");
  const belowSkills =
    skillsIndex === -1 ? directorySegments : directorySegments.slice(skillsIndex + 1);
  const meaningful = belowSkills.find((segment) => segment !== "in-progress");

  return meaningful ?? "uncategorized";
};

const isDraftPath = (sourcePath: string): boolean => {
  const segments = sourcePath.split("/");

  return segments.some(
    (segment, index) => segment === "skills" && segments[index + 1] === "in-progress",
  );
};

const compareCatalogSkills = (
  left: ProjectContextCatalogSkill,
  right: ProjectContextCatalogSkill,
): number =>
  Number(left.entry.draft) - Number(right.entry.draft) ||
  compareCodePoints(left.category, right.category) ||
  compareCodePoints(left.entry.name, right.entry.name);

export class ProjectContextCatalog extends Context.Service<
  ProjectContextCatalog,
  {
    readonly discover: (
      sourceRoot: string,
    ) => Effect.Effect<
      ReadonlyArray<ProjectContextCatalogSkill>,
      PlatformError | ProjectContextCatalogInvalidError
    >;
    readonly digestToolbox: (
      toolbox: ReadonlyArray<ProjectContextToolboxEntry>,
    ) => Effect.Effect<string, PlatformError | ProjectContextCatalogInvalidError>;
    readonly readToolbox: (
      toolboxRoot: string,
    ) => Effect.Effect<
      ReadonlyArray<ProjectContextToolboxEntry>,
      PlatformError | ProjectContextCatalogInvalidError
    >;
  }
>()("@urban/dotai/project-context/ProjectContextCatalog") {
  static readonly layer = Layer.effect(
    ProjectContextCatalog,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const crypto = yield* Crypto.Crypto;

      const digestToolbox = (toolbox: ReadonlyArray<ProjectContextToolboxEntry>) =>
        digestProjectSkillToolbox(
          toolbox.flatMap(
            (entry): ReadonlyArray<ProjectSkillToolboxEntry> =>
              entry._tag === "File"
                ? [
                    {
                      _tag: "File",
                      content: entry.content,
                      executable: entry.executable,
                      path: entry.path,
                    },
                  ]
                : [],
          ),
        ).pipe(
          Effect.provideService(Crypto.Crypto, crypto),
          Effect.mapError((error) =>
            error._tag === "PlatformError"
              ? error
              : ProjectContextCatalogInvalidError.make({
                  path: error.path,
                  reason: error.reason,
                }),
          ),
        );

      const readTree = Effect.fnUntraced(function* (
        lexicalRoot: string,
        canonicalRoot: string,
      ): Effect.fn.Return<
        ReadonlyArray<ProjectContextToolboxEntry>,
        PlatformError | ProjectContextCatalogInvalidError
      > {
        const walk = Effect.fnUntraced(function* (
          lexicalDirectory: string,
          canonicalDirectory: string,
          relativeSegments: ReadonlyArray<string>,
        ): Effect.fn.Return<
          ReadonlyArray<ProjectContextToolboxEntry>,
          PlatformError | ProjectContextCatalogInvalidError
        > {
          const names = (yield* fileSystem.readDirectory(lexicalDirectory)).toSorted(
            compareCodePoints,
          );
          const entries: Array<ProjectContextToolboxEntry> = [];

          for (const name of names) {
            if (!isSafeEntryName(name)) {
              return yield* invalidCatalog(
                path.join(lexicalDirectory, name),
                "Expected a safe relative toolbox entry name.",
              );
            }
            if (name.startsWith(".")) {
              continue;
            }

            const lexicalEntry = path.join(lexicalDirectory, name);
            const canonicalEntry = yield* fileSystem.realPath(lexicalEntry);
            const expectedCanonicalEntry = path.join(canonicalDirectory, name);
            if (canonicalEntry !== expectedCanonicalEntry) {
              return yield* invalidCatalog(lexicalEntry, "Symbolic links are not supported.");
            }

            const info = yield* fileSystem.stat(lexicalEntry);
            const entrySegments = [...relativeSegments, name];
            const relativePath = entrySegments.join("/");

            if (info.type === "Directory") {
              entries.push({ _tag: "Directory", path: relativePath });
              entries.push(...(yield* walk(lexicalEntry, canonicalEntry, entrySegments)));
              continue;
            }
            if (info.type === "File") {
              entries.push({
                _tag: "File",
                content: yield* fileSystem.readFile(lexicalEntry),
                executable: (info.mode & 0o111) !== 0,
                mode: info.mode & 0o777,
                path: relativePath,
              });
              continue;
            }

            return yield* invalidCatalog(
              lexicalEntry,
              "Only regular files and directories are supported.",
            );
          }

          return entries;
        });

        return yield* walk(lexicalRoot, canonicalRoot, []);
      });

      const readToolbox = Effect.fnUntraced(function* (
        toolboxRoot: string,
      ): Effect.fn.Return<
        ReadonlyArray<ProjectContextToolboxEntry>,
        PlatformError | ProjectContextCatalogInvalidError
      > {
        const info = yield* fileSystem.stat(toolboxRoot);
        if (info.type !== "Directory") {
          return yield* invalidCatalog(toolboxRoot, "Expected a toolbox directory.");
        }

        const canonicalRoot = yield* fileSystem.realPath(toolboxRoot);
        return yield* readTree(toolboxRoot, canonicalRoot);
      });

      const discoverManifestPaths = Effect.fnUntraced(function* (
        lexicalRoot: string,
        canonicalRoot: string,
      ): Effect.fn.Return<
        ReadonlyArray<string>,
        PlatformError | ProjectContextCatalogInvalidError
      > {
        const walk = Effect.fnUntraced(function* (
          lexicalDirectory: string,
          canonicalDirectory: string,
          relativeSegments: ReadonlyArray<string>,
        ): Effect.fn.Return<
          ReadonlyArray<string>,
          PlatformError | ProjectContextCatalogInvalidError
        > {
          const names = (yield* fileSystem.readDirectory(lexicalDirectory)).toSorted(
            compareCodePoints,
          );
          const manifests: Array<string> = [];

          for (const name of names) {
            if (!isSafeEntryName(name)) {
              return yield* invalidCatalog(
                path.join(lexicalDirectory, name),
                "Expected a safe relative catalog entry name.",
              );
            }
            if (name.startsWith(".")) {
              continue;
            }

            const lexicalEntry = path.join(lexicalDirectory, name);
            const canonicalEntry = yield* fileSystem.realPath(lexicalEntry);
            if (canonicalEntry !== path.join(canonicalDirectory, name)) {
              return yield* invalidCatalog(lexicalEntry, "Symbolic links are not supported.");
            }

            const info = yield* fileSystem.stat(lexicalEntry);
            const entrySegments = [...relativeSegments, name];
            if (info.type === "Directory") {
              manifests.push(...(yield* walk(lexicalEntry, canonicalEntry, entrySegments)));
            } else if (info.type === "File" && name === "SKILL.md") {
              manifests.push(entrySegments.join("/"));
            }
          }

          return manifests;
        });

        return yield* walk(lexicalRoot, canonicalRoot, []);
      });

      const discover = Effect.fnUntraced(function* (
        sourceRoot: string,
      ): Effect.fn.Return<
        ReadonlyArray<ProjectContextCatalogSkill>,
        PlatformError | ProjectContextCatalogInvalidError
      > {
        const sourceInfo = yield* fileSystem.stat(sourceRoot);
        if (sourceInfo.type !== "Directory") {
          return yield* invalidCatalog(sourceRoot, "Expected a source catalog directory.");
        }

        const canonicalSourceRoot = yield* fileSystem.realPath(sourceRoot);
        const manifestPaths = yield* discoverManifestPaths(sourceRoot, canonicalSourceRoot);
        const discovered: Array<ProjectContextCatalogSkill> = [];

        for (const manifestRelativePath of manifestPaths) {
          const sourcePath =
            manifestRelativePath === "SKILL.md"
              ? "."
              : manifestRelativePath.slice(0, -"/SKILL.md".length);
          const toolboxPath =
            sourcePath === "." ? sourceRoot : path.join(sourceRoot, ...sourcePath.split("/"));
          const manifestPath = path.join(toolboxPath, "SKILL.md");
          const manifestContent = yield* fileSystem.readFileString(manifestPath);
          const manifest = yield* decodeAgentSkillManifest(manifestContent).pipe(
            Effect.mapError((error) =>
              ProjectContextCatalogInvalidError.make({ path: manifestPath, reason: error.reason }),
            ),
          );
          const directoryName = path.basename(toolboxPath);
          if (manifest.name !== directoryName) {
            return yield* invalidCatalog(
              manifestPath,
              `Skill name '${manifest.name}' must match directory '${directoryName}'.`,
            );
          }

          yield* Schema.decodeEffect(ProjectSkillNameSchema)(manifest.name).pipe(
            Effect.mapError((error) =>
              ProjectContextCatalogInvalidError.make({ path: manifestPath, reason: error.message }),
            ),
          );
          yield* Schema.decodeEffect(ProjectSkillDescriptionSchema)(manifest.description).pipe(
            Effect.mapError((error) =>
              ProjectContextCatalogInvalidError.make({ path: manifestPath, reason: error.message }),
            ),
          );
          const normalizedSourcePath = toPosixPath(path, sourcePath);
          yield* Schema.decodeEffect(ProjectSkillSourcePathSchema)(normalizedSourcePath).pipe(
            Effect.mapError((error) =>
              ProjectContextCatalogInvalidError.make({ path: manifestPath, reason: error.message }),
            ),
          );

          const toolbox = yield* readToolbox(toolboxPath);
          const sourceDigest = yield* digestToolbox(toolbox).pipe(
            Effect.mapError((error) =>
              error._tag === "PlatformError"
                ? error
                : ProjectContextCatalogInvalidError.make({
                    path: toolboxPath,
                    reason: error.reason,
                  }),
            ),
          );
          const entry = yield* Schema.decodeEffect(ProjectSkillRegistryEntrySchema)({
            description: manifest.description,
            draft: isDraftPath(normalizedSourcePath),
            name: manifest.name,
            sourceDigest,
            sourcePath: normalizedSourcePath,
          }).pipe(
            Effect.mapError((error) =>
              ProjectContextCatalogInvalidError.make({ path: manifestPath, reason: error.message }),
            ),
          );

          discovered.push({ category: categoryFor(normalizedSourcePath), entry, toolbox });
        }

        const duplicate = discovered
          .toSorted((left, right) => compareCodePoints(left.entry.name, right.entry.name))
          .find((skill, index, skills) => skills[index - 1]?.entry.name === skill.entry.name);
        if (duplicate !== undefined) {
          return yield* invalidCatalog(
            path.join(sourceRoot, duplicate.entry.sourcePath),
            `Duplicate project skill name: ${duplicate.entry.name}`,
          );
        }

        return discovered.toSorted(compareCatalogSkills);
      });

      return ProjectContextCatalog.of({ digestToolbox, discover, readToolbox });
    }),
  );
}
