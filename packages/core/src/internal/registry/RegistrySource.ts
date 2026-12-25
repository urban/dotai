import { skillProvenanceFromStage } from "../source/SkillSnapshot.js";
import { PathEvidence } from "../filesystem/PathEvidence.js";
import { Context, Effect, FileSystem, Layer, Path, Schema } from "effect";
import { CoreConfig } from "../../CoreConfig.js";
import { SourceWorkspace } from "../source/SourceWorkspace.js";
import { decodeAgentSkillManifest } from "../source/AgentSkillManifest.js";
import { Toolbox } from "../toolbox/Toolbox.js";
import { CanonicalPathSchema, DescriptionSchema, SkillNameSchema } from "./RegistryState.js";
import { RegistryError } from "./RegistryError.js";

type SkillName = typeof SkillNameSchema.Type;
type SkillOrigin = import("./RegistryState.js").SkillOrigin;
type SkillProvenance = import("../source/SkillSnapshot.js").SkillProvenance;
type AgentSkillManifest = import("../source/AgentSkillManifest.js").AgentSkillManifest;
type StagedSource = import("../source/Source.js").StagedSource;
type PlatformError = import("effect/PlatformError").PlatformError;
type ToolboxError = import("../toolbox/Toolbox.js").ToolboxError;
type Scope = import("effect/Scope").Scope;
type WorkspaceError = Effect.Error<ReturnType<SourceWorkspace["Service"]["stage"]>>;
export interface SourceSkill {
  readonly name: SkillName;
  readonly root: string;
  readonly origin: SkillProvenance;
  readonly manifest: AgentSkillManifest & { readonly name: SkillName };
}

export const validateIndependentManifest = Effect.fnUntraced(function* (
  root: string,
  manifest: AgentSkillManifest,
) {
  const name = yield* Schema.decodeEffect(SkillNameSchema)(manifest.name).pipe(
    Effect.mapError(() =>
      RegistryError.make({
        path: root,
        reason: "Skill names must contain at most 64 lowercase letters, digits and single hyphens.",
      }),
    ),
  );
  yield* Schema.decodeEffect(DescriptionSchema)(manifest.description).pipe(
    Effect.mapError(() =>
      RegistryError.make({
        path: root,
        reason: "Skill description must be nonempty and at most 1024 characters.",
      }),
    ),
  );
  if (manifest.metadata.dependencies.length > 0) {
    return yield* RegistryError.make({
      path: root,
      reason:
        "Independent skills require metadata.dependencies to be absent or an empty array. Move supporting resources into this toolbox; Dotai will not load dependencies.",
    });
  }
  return { ...manifest, name };
});

export class RegistrySource extends Context.Service<
  RegistrySource,
  {
    readonly localToolbox: (
      location: string,
      name: SkillName,
    ) => Effect.Effect<
      SourceSkill & { readonly origin: Extract<SkillOrigin, { readonly kind: "local" }> },
      | PlatformError
      | RegistryError
      | ToolboxError
      | import("../../CoreConfig.js").MissingHomeDirectoryError
    >;
    readonly discover: (
      locator: string,
    ) => Effect.Effect<
      ReadonlyArray<SourceSkill>,
      WorkspaceError | PlatformError | RegistryError | ToolboxError,
      Scope
    >;
    readonly readManifest: (
      root: string,
      expectedName: SkillName,
    ) => Effect.Effect<SourceSkill["manifest"], PlatformError | RegistryError>;
    readonly acquire: (
      origin: SkillOrigin,
    ) => Effect.Effect<
      SourceSkill,
      WorkspaceError | PlatformError | RegistryError | ToolboxError,
      Scope
    >;
  }
>()("@urban/dotai-core/internal/registry/RegistrySource") {
  static readonly layer = Layer.effect(
    RegistrySource,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const evidence = yield* PathEvidence;
      const pathIdentity = (location: string) =>
        evidence
          .inspect(location)
          .pipe(
            Effect.mapError((error) =>
              RegistryError.make({ path: location, reason: String(error) }),
            ),
          );
      const path = yield* Path.Path;
      const workspace = yield* SourceWorkspace;
      const config = yield* CoreConfig;
      const toolbox = yield* Toolbox;
      const readManifest = Effect.fnUntraced(function* (root: string, expectedName: SkillName) {
        const manifest = yield* decodeAgentSkillManifest(
          yield* fs.readFileString(path.join(root, "SKILL.md")),
        ).pipe(
          Effect.mapError((error) =>
            RegistryError.make({ path: root, reason: `Invalid SKILL.md: ${error.reason}` }),
          ),
        );
        const validated = yield* validateIndependentManifest(root, manifest);
        if (validated.name !== expectedName) {
          return yield* RegistryError.make({
            path: root,
            reason: `Declared name ${manifest.name} differs from expected ${expectedName}; explicitly reconcile the source name/path.`,
          });
        }
        return validated;
      });
      const inventory = Effect.fnUntraced(function* (
        staged: StagedSource,
      ): Effect.fn.Return<
        ReadonlyArray<SourceSkill>,
        PlatformError | RegistryError | ToolboxError
      > {
        const selectionRoot = yield* fs.realPath(staged.selectionPath);
        const rootInfo = yield* pathIdentity(selectionRoot);
        if (!rootInfo.isDirectory()) {
          return yield* RegistryError.make({
            path: selectionRoot,
            reason: "Source must be a directory.",
          });
        }
        const candidates = new Set<string>();
        if (yield* fs.exists(path.join(selectionRoot, "SKILL.md"))) {
          candidates.add(selectionRoot);
        } else {
          const roots = [
            selectionRoot,
            ...[
              "skills",
              "skills/.curated",
              "skills/.experimental",
              "skills/.system",
              ".agents/skills",
            ].map((relative) => path.join(selectionRoot, relative)),
          ];
          for (const root of roots) {
            if (!(yield* fs.exists(root))) {
              continue;
            }
            if ((yield* fs.realPath(root)) !== root) {
              return yield* RegistryError.make({
                path: root,
                reason: "Discovery roots must not traverse symlinks.",
              });
            }
            if (!(yield* pathIdentity(root)).isDirectory()) {
              continue;
            }
            for (const name of yield* fs.readDirectory(root)) {
              const candidate = path.join(root, name);
              if (
                (yield* pathIdentity(candidate)).isDirectory() &&
                (yield* fs.exists(path.join(candidate, "SKILL.md")))
              ) {
                candidates.add(candidate);
              }
            }
          }
        }
        const skills: Array<SourceSkill> = [];
        for (const root of candidates) {
          if ((yield* fs.realPath(root)) !== root) {
            return yield* RegistryError.make({
              path: root,
              reason: "Discovered skill must not traverse a source symlink.",
            });
          }
          const manifest = yield* decodeAgentSkillManifest(
            yield* fs.readFileString(path.join(root, "SKILL.md")),
          ).pipe(
            Effect.mapError((error) => RegistryError.make({ path: root, reason: error.reason })),
          );
          const name = yield* Schema.decodeEffect(SkillNameSchema)(manifest.name).pipe(
            Effect.mapError(() =>
              RegistryError.make({ path: root, reason: "Invalid skill name." }),
            ),
          );
          yield* Schema.decodeEffect(DescriptionSchema)(manifest.description).pipe(
            Effect.mapError(() =>
              RegistryError.make({ path: root, reason: "Invalid skill description." }),
            ),
          );
          const originalDirectory =
            root === selectionRoot &&
            staged.normalizedSource._tag === "GitSource" &&
            staged.normalizedSource.subpath === undefined
              ? staged.normalizedSource.URL.replace(/\/$/u, "")
                  .split("/")
                  .at(-1)
                  ?.replace(/\.git$/u, "")
              : path.basename(root);
          if (originalDirectory !== name) {
            return yield* RegistryError.make({
              path: root,
              reason: `Directory name must agree with declared skill name ${manifest.name}.`,
            });
          }
          if (skills.some((skill) => skill.name === name)) {
            return yield* RegistryError.make({
              path: selectionRoot,
              reason: `Ambiguous duplicate source name ${manifest.name}. Narrow SOURCE to the intended skill; rename cannot disambiguate discovery.`,
            });
          }
          const origin = yield* skillProvenanceFromStage(staged, root, name).pipe(
            Effect.provideService(FileSystem.FileSystem, fs),
            Effect.provideService(Path.Path, path),
            Effect.mapError((error) => RegistryError.make({ path: root, reason: String(error) })),
          );
          skills.push({ name, root, origin, manifest: { ...manifest, name } });
        }
        return skills.toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      });
      const discover = Effect.fnUntraced(function* (locator: string) {
        return yield* inventory(yield* workspace.stage(locator));
      });
      const acquire = Effect.fnUntraced(function* (origin: SkillOrigin) {
        if (origin.kind === "local") {
          if ((yield* fs.realPath(origin.path)) !== origin.path) {
            return yield* RegistryError.make({
              path: origin.path,
              reason: "Recorded canonical source root has moved or changed.",
            });
          }
          const root = path.join(origin.path, origin.skillPath);
          if ((yield* fs.realPath(root)) !== root) {
            return yield* RegistryError.make({
              path: root,
              reason: "Recorded source skill path has changed identity.",
            });
          }
          const manifest = yield* readManifest(root, origin.skillName);
          yield* toolbox.read(root);
          return { name: origin.skillName, root, origin, manifest };
        }
        const staged = yield* workspace.stageNormalized({
          _tag: "GitSource",
          URL: origin.url,
          ...(origin.requestedRef.kind === "default"
            ? undefined
            : { ref: origin.requestedRef.value }),
          ...(origin.namespacePath === "." ? undefined : { subpath: origin.namespacePath }),
        });
        const root = path.join(staged.selectionPath, origin.skillPath);
        if ((yield* fs.realPath(root)) !== root || !(yield* pathIdentity(root)).isDirectory()) {
          return yield* RegistryError.make({
            reason: `Original skill ${origin.skillName} at ${origin.skillPath} is unavailable or renamed; explicitly reconcile provenance.`,
          });
        }
        const directoryName =
          origin.skillPath === "." && origin.namespacePath === "."
            ? origin.url
                .replace(/\/$/u, "")
                .split("/")
                .at(-1)
                ?.replace(/\.git$/u, "")
            : path.basename(root);
        if (directoryName !== origin.skillName) {
          return yield* RegistryError.make({
            path: root,
            reason: "Recorded skill directory does not match its original name.",
          });
        }
        if (!("commit" in staged)) {
          return yield* RegistryError.make({
            path: root,
            reason: "Git acquisition lacks verified commit provenance.",
          });
        }
        const manifest = yield* readManifest(root, origin.skillName);
        yield* toolbox.read(root);
        return {
          name: origin.skillName,
          root,
          origin: { ...origin, commit: staged.commit },
          manifest,
        };
      });
      const localToolbox = Effect.fnUntraced(function* (location: string, name: SkillName) {
        if (location.trim().length === 0) {
          return yield* RegistryError.make({
            reason: "--path must identify a local toolbox directory.",
          });
        }
        const directories = yield* config.getDirectories;
        const root = yield* fs
          .realPath(path.resolve(directories.currentWorkingDirectory, location))
          .pipe(
            Effect.flatMap(Schema.decodeEffect(CanonicalPathSchema)),
            Effect.catchTag("SchemaError", () =>
              RegistryError.make({ path: location, reason: "Invalid canonical toolbox path." }),
            ),
          );
        if (!(yield* pathIdentity(root)).isDirectory() || path.basename(root) !== name) {
          return yield* RegistryError.make({
            path: root,
            reason: `Toolbox directory name must agree with ${name}.`,
          });
        }
        const manifest = yield* readManifest(root, name);
        yield* toolbox.read(root);
        return {
          name,
          root,
          manifest,
          origin: { kind: "local", path: root, skillPath: ".", skillName: name },
        } satisfies SourceSkill;
      });
      return RegistrySource.of({ discover, readManifest, acquire, localToolbox });
    }),
  );
}
