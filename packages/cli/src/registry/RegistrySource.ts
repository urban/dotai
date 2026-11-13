import { PathEvidence } from "../filesystem/PathEvidence";
import { Context, Effect, FileSystem, Layer, Path, Schema } from "effect";
import { SourceWorkspace } from "../source/SourceWorkspace";
import { decodeAgentSkillManifest } from "../source/AgentSkillManifest";
import { Toolbox } from "../toolbox/Toolbox";
import {
  DescriptionSchema,
  GitOriginSchema,
  LocalOriginSchema,
  RequestedRefSchema,
  SkillNameSchema,
} from "./RegistryState";
import { RegistryError } from "./RegistryError";

type SkillOrigin = import("./RegistryState").SkillOrigin;
type AgentSkillManifest = import("../source/AgentSkillManifest").AgentSkillManifest;
type StagedSource = import("../source/Source").StagedSource;
type PlatformError = import("effect/PlatformError").PlatformError;
type ToolboxError = import("../toolbox/Toolbox").ToolboxError;
type Scope = import("effect/Scope").Scope;
type WorkspaceError = Effect.Error<ReturnType<SourceWorkspace["Service"]["stage"]>>;
export interface SourceSkill {
  readonly name: string;
  readonly root: string;
  readonly origin: SkillOrigin;
  readonly manifest: AgentSkillManifest;
  readonly commit: string | undefined;
}

export const validateIndependentManifest = Effect.fnUntraced(function* (
  root: string,
  manifest: AgentSkillManifest,
) {
  yield* Schema.decodeEffect(SkillNameSchema)(manifest.name).pipe(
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
  if (manifest.metadata.dependencies.length > 0)
    return yield* RegistryError.make({
      path: root,
      reason:
        "Independent skills require metadata.dependencies to be absent or an empty array. Move supporting resources into this toolbox; Dotai will not load dependencies.",
    });
});

export class RegistrySource extends Context.Service<
  RegistrySource,
  {
    readonly discover: (
      locator: string,
    ) => Effect.Effect<
      ReadonlyArray<SourceSkill>,
      WorkspaceError | PlatformError | RegistryError | ToolboxError,
      Scope
    >;
    readonly readManifest: (
      root: string,
      expectedName: string,
    ) => Effect.Effect<AgentSkillManifest, PlatformError | RegistryError>;
    readonly acquire: (
      origin: SkillOrigin,
    ) => Effect.Effect<
      SourceSkill,
      WorkspaceError | PlatformError | RegistryError | ToolboxError,
      Scope
    >;
  }
>()("@urban/dotai/registry/RegistrySource") {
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
      const toolbox = yield* Toolbox;
      const readManifest = Effect.fnUntraced(function* (root: string, expectedName: string) {
        const manifest = yield* decodeAgentSkillManifest(
          yield* fs.readFileString(path.join(root, "SKILL.md")),
        ).pipe(
          Effect.mapError((error) =>
            RegistryError.make({ path: root, reason: `Invalid SKILL.md: ${error.reason}` }),
          ),
        );
        yield* validateIndependentManifest(root, manifest);
        if (manifest.name !== expectedName)
          return yield* RegistryError.make({
            path: root,
            reason: `Declared name ${manifest.name} differs from expected ${expectedName}; explicitly reconcile the source name/path.`,
          });
        return manifest;
      });
      const inventory = Effect.fnUntraced(function* (
        staged: StagedSource,
      ): Effect.fn.Return<
        ReadonlyArray<SourceSkill>,
        PlatformError | RegistryError | ToolboxError
      > {
        const selectionRoot = yield* fs.realPath(staged.selectionPath);
        const rootInfo = yield* pathIdentity(selectionRoot);
        if (!rootInfo.isDirectory())
          return yield* RegistryError.make({
            path: selectionRoot,
            reason: "Source must be a directory.",
          });
        const commit = "commit" in staged ? staged.commit : undefined;
        const candidates = new Set<string>();
        if (yield* fs.exists(path.join(selectionRoot, "SKILL.md"))) candidates.add(selectionRoot);
        else {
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
            if (!(yield* fs.exists(root))) continue;
            if ((yield* fs.realPath(root)) !== root)
              return yield* RegistryError.make({
                path: root,
                reason: "Discovery roots must not traverse symlinks.",
              });
            if (!(yield* pathIdentity(root)).isDirectory()) continue;
            for (const name of yield* fs.readDirectory(root)) {
              const candidate = path.join(root, name);
              if (
                (yield* pathIdentity(candidate)).isDirectory() &&
                (yield* fs.exists(path.join(candidate, "SKILL.md")))
              )
                candidates.add(candidate);
            }
          }
        }
        const skills: Array<SourceSkill> = [];
        for (const root of candidates) {
          if ((yield* fs.realPath(root)) !== root)
            return yield* RegistryError.make({
              path: root,
              reason: "Discovered skill must not traverse a source symlink.",
            });
          const manifest = yield* decodeAgentSkillManifest(
            yield* fs.readFileString(path.join(root, "SKILL.md")),
          ).pipe(
            Effect.mapError((error) => RegistryError.make({ path: root, reason: error.reason })),
          );
          yield* Schema.decodeEffect(SkillNameSchema)(manifest.name).pipe(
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
          if (originalDirectory !== manifest.name)
            return yield* RegistryError.make({
              path: root,
              reason: `Directory name must agree with declared skill name ${manifest.name}.`,
            });
          if (skills.some((skill) => skill.name === manifest.name))
            return yield* RegistryError.make({
              path: selectionRoot,
              reason: `Ambiguous duplicate source name ${manifest.name}. Narrow SOURCE to the intended skill; rename cannot disambiguate discovery.`,
            });
          const relative = path.relative(selectionRoot, root) || ".";
          const normalized = staged.normalizedSource;
          const requestedRef = normalized._tag === "GitSource" ? normalized.ref : undefined;
          const ref =
            requestedRef === undefined
              ? RequestedRefSchema.make({ kind: "default" })
              : requestedRef.toLowerCase() === commit
                ? RequestedRefSchema.make({ kind: "commit", value: requestedRef.toLowerCase() })
                : RequestedRefSchema.make({ kind: "named", value: requestedRef });
          let url = normalized._tag === "GitSource" ? normalized.URL : "";
          if (URL.canParse(url)) {
            const parsed = new URL(url);
            parsed.password = "";
            if (parsed.protocol !== "ssh:") parsed.username = "";
            parsed.hash = "";
            url = parsed.href;
          }
          const origin: SkillOrigin =
            normalized._tag === "LocalSource"
              ? LocalOriginSchema.make({
                  kind: "local",
                  path: selectionRoot,
                  skillPath: relative,
                  skillName: manifest.name,
                })
              : GitOriginSchema.make({
                  kind: "git",
                  url,
                  requestedRef: ref,
                  namespacePath: path.relative(staged.namespacePath, staged.selectionPath) || ".",
                  skillPath: relative,
                  skillName: manifest.name,
                });
          skills.push({ name: manifest.name, root, origin, manifest, commit });
        }
        return skills.toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      });
      const discover = Effect.fnUntraced(function* (locator: string) {
        return yield* inventory(yield* workspace.stage(locator));
      });
      const acquire = Effect.fnUntraced(function* (origin: SkillOrigin) {
        if (origin.kind === "local") {
          if ((yield* fs.realPath(origin.path)) !== origin.path)
            return yield* RegistryError.make({
              path: origin.path,
              reason: "Recorded canonical source root has moved or changed.",
            });
          const root = path.join(origin.path, origin.skillPath);
          if ((yield* fs.realPath(root)) !== root)
            return yield* RegistryError.make({
              path: root,
              reason: "Recorded source skill path has changed identity.",
            });
          const manifest = yield* readManifest(root, origin.skillName);
          yield* toolbox.read(root);
          return { name: origin.skillName, root, origin, manifest, commit: undefined };
        }
        const staged = yield* workspace.stageNormalized({
          _tag: "GitSource",
          URL: origin.url,
          ...(origin.requestedRef.kind === "default" ? {} : { ref: origin.requestedRef.value }),
          ...(origin.namespacePath === "." ? {} : { subpath: origin.namespacePath }),
        });
        const root = path.join(staged.selectionPath, origin.skillPath);
        if ((yield* fs.realPath(root)) !== root || !(yield* pathIdentity(root)).isDirectory())
          return yield* RegistryError.make({
            reason: `Original skill ${origin.skillName} at ${origin.skillPath} is unavailable or renamed; explicitly reconcile provenance.`,
          });
        const directoryName =
          origin.skillPath === "." && origin.namespacePath === "."
            ? origin.url
                .replace(/\/$/u, "")
                .split("/")
                .at(-1)
                ?.replace(/\.git$/u, "")
            : path.basename(root);
        if (directoryName !== origin.skillName)
          return yield* RegistryError.make({
            path: root,
            reason: "Recorded skill directory does not match its original name.",
          });
        if (!("commit" in staged))
          return yield* RegistryError.make({
            path: root,
            reason: "Git acquisition lacks verified commit provenance.",
          });
        const manifest = yield* readManifest(root, origin.skillName);
        yield* toolbox.read(root);
        return { name: origin.skillName, root, origin, manifest, commit: staged.commit };
      });
      return RegistrySource.of({ discover, readManifest, acquire });
    }),
  );
}
