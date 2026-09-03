import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
type PlatformError = import("effect/PlatformError").PlatformError;
import { Context, Effect, Layer } from "effect";

import { decodeAgentSkillManifest } from "../source/AgentSkillManifest";
import { DiscoveryRootNotFoundError, SkillManifestInvalidError } from "../source/SourceErrors";
type AgentSkillManifest = import("../source/AgentSkillManifest").AgentSkillManifest;
type NormalizedSource = import("../source/Source").NormalizedSource;
type DiscoveredSkill = import("./Skill").DiscoveredSkill;
type InstalledSkill = import("./Skill").InstalledSkill;
type SourceInventory = import("./Skill").SourceInventory;

interface ParsedSkillDirectory {
  readonly manifest: AgentSkillManifest;
  readonly skillName: string;
  readonly skillPath: string;
}

const sourceDiscoveryRelativeRoots = [
  "skills",
  "skills/.curated",
  "skills/.experimental",
  "skills/.system",
  ".agents/skills",
] as const;

export class SkillCatalog extends Context.Service<
  SkillCatalog,
  {
    readonly discoverInstalledSkills: (
      skillsPath: string,
    ) => Effect.Effect<
      ReadonlyArray<InstalledSkill>,
      PlatformError | DiscoveryRootNotFoundError | SkillManifestInvalidError
    >;
    readonly listInstalledSkills: (
      skillsPath: string,
    ) => Effect.Effect<
      ReadonlyArray<string>,
      PlatformError | DiscoveryRootNotFoundError | SkillManifestInvalidError
    >;
    readonly discoverSourceSkills: (
      sourceRoot: string,
      source: NormalizedSource,
    ) => Effect.Effect<
      SourceInventory,
      PlatformError | DiscoveryRootNotFoundError | SkillManifestInvalidError
    >;
  }
>()("@urban/dotai/skills/SkillCatalog") {
  static readonly layer = Layer.effect(
    SkillCatalog,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      const parseDiscoveredSkill = Effect.fnUntraced(function* (
        skillPath: string,
        source?: string,
      ): Effect.fn.Return<ParsedSkillDirectory, PlatformError | SkillManifestInvalidError> {
        const manifestPath = path.join(skillPath, "SKILL.md");
        const manifestFile = yield* fileSystem.readFileString(manifestPath);
        const manifest = yield* decodeAgentSkillManifest(manifestFile).pipe(
          Effect.mapError((error) =>
            SkillManifestInvalidError.make({
              manifestPath,
              reason: error.reason,
              source,
            }),
          ),
        );

        return {
          manifest,
          skillName: manifest.name,
          skillPath,
        };
      });

      const ensureDiscoveryRootDirectory = Effect.fnUntraced(function* (
        sourceRoot: string,
        source?: string,
      ): Effect.fn.Return<void, PlatformError | DiscoveryRootNotFoundError> {
        const sourceRootExists = yield* fileSystem.exists(sourceRoot);

        if (!sourceRootExists) {
          return yield* DiscoveryRootNotFoundError.make({
            path: sourceRoot,
            source,
          });
        }

        const sourceRootInfo = yield* fileSystem.stat(sourceRoot);

        if (sourceRootInfo.type !== "Directory") {
          return yield* DiscoveryRootNotFoundError.make({
            path: sourceRoot,
            source,
          });
        }
      });

      const discoverSkillDirectories = Effect.fnUntraced(function* (
        sourceRoot: string,
        source?: string,
      ): Effect.fn.Return<
        ReadonlyArray<ParsedSkillDirectory>,
        PlatformError | DiscoveryRootNotFoundError | SkillManifestInvalidError
      > {
        yield* ensureDiscoveryRootDirectory(sourceRoot, source);

        const entries = yield* fileSystem.readDirectory(sourceRoot);
        const discoveredSkills: Array<ParsedSkillDirectory> = [];

        for (const entry of entries) {
          const entryPath = path.join(sourceRoot, entry);
          const info = yield* fileSystem.stat(entryPath);

          if (info.type !== "Directory") {
            continue;
          }

          const manifestPath = path.join(entryPath, "SKILL.md");
          const hasManifest = yield* fileSystem.exists(manifestPath);

          if (!hasManifest) {
            continue;
          }

          discoveredSkills.push(yield* parseDiscoveredSkill(entryPath, source));
        }

        discoveredSkills.sort((left, right) => left.skillName.localeCompare(right.skillName));

        return discoveredSkills;
      });

      const discoverSourceSkillDirectories = Effect.fnUntraced(function* (
        sourceRoot: string,
        source: string,
      ): Effect.fn.Return<
        ReadonlyArray<ParsedSkillDirectory>,
        PlatformError | DiscoveryRootNotFoundError | SkillManifestInvalidError
      > {
        yield* ensureDiscoveryRootDirectory(sourceRoot, source);

        const discoveredByName = new Map<string, ParsedSkillDirectory>();
        const rootManifestPath = path.join(sourceRoot, "SKILL.md");
        const hasRootManifest = yield* fileSystem.exists(rootManifestPath);

        if (hasRootManifest) {
          const rootSkill = yield* parseDiscoveredSkill(sourceRoot, source);
          discoveredByName.set(rootSkill.skillName, rootSkill);
        }

        const rootSkills = yield* discoverSkillDirectories(sourceRoot, source);

        for (const rootSkill of rootSkills) {
          if (!discoveredByName.has(rootSkill.skillName)) {
            discoveredByName.set(rootSkill.skillName, rootSkill);
          }
        }

        for (const relativeRoot of sourceDiscoveryRelativeRoots) {
          const candidateRoot = path.join(sourceRoot, relativeRoot);
          const candidateExists = yield* fileSystem.exists(candidateRoot);

          if (!candidateExists) {
            continue;
          }

          const candidateInfo = yield* fileSystem.stat(candidateRoot);

          if (candidateInfo.type !== "Directory") {
            continue;
          }

          const candidateSkills = yield* discoverSkillDirectories(candidateRoot, source);

          for (const candidateSkill of candidateSkills) {
            if (!discoveredByName.has(candidateSkill.skillName)) {
              discoveredByName.set(candidateSkill.skillName, candidateSkill);
            }
          }
        }

        return [...discoveredByName.values()].sort((left, right) =>
          left.skillName.localeCompare(right.skillName),
        );
      });

      const listInstalledSkills = Effect.fnUntraced(function* (
        skillsPath: string,
      ): Effect.fn.Return<
        ReadonlyArray<string>,
        PlatformError | DiscoveryRootNotFoundError | SkillManifestInvalidError
      > {
        const discoveredSkills = yield* discoverInstalledSkills(skillsPath);

        return discoveredSkills.map((skill) => skill.skillName);
      });

      const discoverInstalledSkills = Effect.fnUntraced(function* (
        skillsPath: string,
      ): Effect.fn.Return<
        ReadonlyArray<InstalledSkill>,
        PlatformError | DiscoveryRootNotFoundError | SkillManifestInvalidError
      > {
        const skillsPathExists = yield* fileSystem.exists(skillsPath);

        if (!skillsPathExists) {
          return [];
        }
        const discoveredSkills = yield* discoverSkillDirectories(skillsPath);

        return discoveredSkills.map(
          (skill): InstalledSkill => ({
            manifest: skill.manifest,
            skillName: skill.skillName,
            skillPath: skill.skillPath,
          }),
        );
      });

      const discoverSourceSkills = Effect.fnUntraced(function* (
        sourceRoot: string,
        source: NormalizedSource,
      ): Effect.fn.Return<
        SourceInventory,
        PlatformError | DiscoveryRootNotFoundError | SkillManifestInvalidError
      > {
        const discoveredSkills = yield* discoverSourceSkillDirectories(
          sourceRoot,
          source._tag === "LocalSource" ? source.filepath : source.URL,
        );
        const sourcedSkills = discoveredSkills.map(
          (skill): DiscoveredSkill => ({
            ...skill,
            source,
          }),
        );

        return {
          allSkills: sourcedSkills,
          visibleSkills: sourcedSkills.filter((skill) => !skill.manifest.metadata.internal),
        };
      });

      return SkillCatalog.of({
        discoverInstalledSkills,
        discoverSourceSkills,
        listInstalledSkills,
      });
    }),
  );
}
