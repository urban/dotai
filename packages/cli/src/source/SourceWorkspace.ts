import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import { Context, Effect, Layer, Schema } from "effect";
import * as ChildProcess from "effect/unstable/process/ChildProcess";
import * as ChildProcessSpawner from "effect/unstable/process/ChildProcessSpawner";

import {
  DiscoveryRootNotFoundError,
  InvalidSourceLocatorError,
  SourceMaterializationFailedError,
} from "./SourceErrors";
type GitSource = import("./Source").GitSource;
type NormalizedSource = import("./Source").NormalizedSource;
type StagedSource = import("./Source").StagedSource;
import { RuntimeDirectories } from "../runtime/RuntimeDirectories";
import { GitSourceSchema, LocalSourceSchema, VerifiedCommitSchema } from "./Source";
type MissingHomeDirectoryError = import("../runtime/RuntimeDirectories").MissingHomeDirectoryError;

const normalizeRef = (value: string): string | undefined => {
  const trimmed = value.trim();

  return trimmed.length === 0 ? undefined : trimmed;
};

const trimTrailingSlash = (value: string): string => value.replace(/\/+$/u, "");

const makeGitSource = (URL: string, ref?: string, subpath?: string): GitSource =>
  GitSourceSchema.make({
    URL,
    ...(ref === undefined ? {} : { ref }),
    ...(subpath === undefined ? {} : { subpath }),
  });

const normalizeHostedShortcut = (
  source: string,
  options: {
    readonly host: string;
    readonly prefix: string;
  },
): GitSource => {
  const withoutPrefix = source.slice(options.prefix.length);
  const hashIndex = withoutPrefix.indexOf("#");
  const repository = hashIndex === -1 ? withoutPrefix : withoutPrefix.slice(0, hashIndex);
  const ref = hashIndex === -1 ? undefined : normalizeRef(withoutPrefix.slice(hashIndex + 1));

  return makeGitSource(`https://${options.host}/${repository}.git`, ref);
};

const isSupportedRemoteUrl = (source: string): boolean => {
  if (!URL.canParse(source)) {
    return false;
  }

  const parsed = new URL(source);

  if (parsed.protocol === "file:" || parsed.protocol === "ssh:") {
    return true;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }

  if (parsed.pathname.endsWith(".git")) {
    return true;
  }

  const pathParts = parsed.pathname.split("/").filter((part) => part.length > 0);

  return (
    (parsed.hostname === "github.com" || parsed.hostname === "gitlab.com") && pathParts.length >= 2
  );
};

const normalizeGitUrl = (source: string): GitSource => {
  if (source.startsWith("github:")) {
    return normalizeHostedShortcut(source, {
      host: "github.com",
      prefix: "github:",
    });
  }

  if (source.startsWith("gitlab:")) {
    return normalizeHostedShortcut(source, {
      host: "gitlab.com",
      prefix: "gitlab:",
    });
  }

  if (source.startsWith("git@")) {
    return makeGitSource(source);
  }

  const parsed = URL.canParse(source) ? new URL(source) : undefined;

  if (parsed === undefined) {
    return makeGitSource(source);
  }

  if (parsed.hostname === "github.com") {
    const parts = parsed.pathname.split("/").filter((part) => part.length > 0);

    if (parts.length >= 4 && parts[2] === "tree") {
      const owner = parts[0];
      const repository = parts[1];
      const ref = parts[3];
      const subpathParts = parts.slice(4);

      if (owner !== undefined && repository !== undefined && ref !== undefined) {
        return makeGitSource(
          `https://github.com/${owner}/${repository}.git`,
          ref,
          subpathParts.length === 0 ? undefined : subpathParts.join("/"),
        );
      }
    }

    if (parts.length >= 2) {
      const owner = parts[0];
      const repository = parts[1];
      const hashRef = normalizeRef(parsed.hash.replace(/^#/u, ""));

      if (owner !== undefined && repository !== undefined) {
        return makeGitSource(
          `https://github.com/${owner}/${trimTrailingSlash(repository).replace(/\.git$/u, "")}.git`,
          hashRef,
        );
      }
    }
  }

  const ref = normalizeRef(parsed.hash.replace(/^#/u, ""));
  parsed.hash = "";
  return makeGitSource(parsed.href, ref);
};

const isGitSourceLocator = (source: string): boolean =>
  source.startsWith("file:") ||
  source.startsWith("github:") ||
  source.startsWith("gitlab:") ||
  source.startsWith("git@") ||
  source.startsWith("ssh://") ||
  (source.endsWith(".git") && !source.startsWith("git://")) ||
  isSupportedRemoteUrl(source);

const isUnsupportedUrlLocator = (source: string): boolean =>
  URL.canParse(source) && !isSupportedRemoteUrl(source);

export class SourceWorkspace extends Context.Service<
  SourceWorkspace,
  {
    readonly stage: (
      source: string,
    ) => Effect.Effect<
      StagedSource,
      | PlatformError.PlatformError
      | MissingHomeDirectoryError
      | DiscoveryRootNotFoundError
      | InvalidSourceLocatorError
      | SourceMaterializationFailedError,
      import("effect/Scope").Scope
    >;
    readonly stageNormalized: (
      source: NormalizedSource,
    ) => Effect.Effect<
      StagedSource,
      | PlatformError.PlatformError
      | MissingHomeDirectoryError
      | DiscoveryRootNotFoundError
      | SourceMaterializationFailedError,
      import("effect/Scope").Scope
    >;
  }
>()("@urban/dotai/source/SourceWorkspace") {
  static readonly layer = Layer.effect(
    SourceWorkspace,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const runtimeDirectories = yield* RuntimeDirectories;
      const childProcessSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;

      const materialize = Effect.fnUntraced(function* (
        normalizedSource: NormalizedSource,
        sourceLocator: string,
      ): Effect.fn.Return<
        StagedSource,
        | PlatformError.PlatformError
        | MissingHomeDirectoryError
        | DiscoveryRootNotFoundError
        | SourceMaterializationFailedError,
        import("effect/Scope").Scope
      > {
        const directories = yield* runtimeDirectories.getDirectories;
        if (normalizedSource._tag === "GitSource") {
          const workspacePath = yield* Effect.acquireRelease(
            fileSystem.makeTempDirectory({
              prefix: "dotai-source-",
            }),
            (workspaceToRemove) =>
              fileSystem
                .remove(workspaceToRemove, {
                  force: true,
                  recursive: true,
                })
                .pipe(Effect.ignore),
          );
          const repositoryPath = path.join(workspacePath, "repo");
          const cloneArguments = [
            "clone",
            "--quiet",
            "--depth",
            "1",
            "--",
            normalizedSource.URL,
            repositoryPath,
          ];

          const exitCode = yield* childProcessSpawner.exitCode(
            ChildProcess.make("git", cloneArguments, {
              cwd: directories.currentWorkingDirectory,
            }),
          );

          if (exitCode !== 0) {
            return yield* SourceMaterializationFailedError.make({
              reason: "git clone failed.",
              source: sourceLocator,
            });
          }

          if (normalizedSource.ref !== undefined) {
            const fetchCode = yield* childProcessSpawner.exitCode(
              ChildProcess.make(
                "git",
                ["fetch", "--quiet", "--depth", "1", "--", "origin", normalizedSource.ref],
                { cwd: repositoryPath },
              ),
            );
            if (fetchCode !== 0)
              return yield* SourceMaterializationFailedError.make({
                reason: "Cannot resolve the requested Git ref or commit.",
                source: sourceLocator,
              });
            const checkoutCode = yield* childProcessSpawner.exitCode(
              ChildProcess.make("git", ["checkout", "--quiet", "--detach", "FETCH_HEAD"], {
                cwd: repositoryPath,
              }),
            );
            if (checkoutCode !== 0)
              return yield* SourceMaterializationFailedError.make({
                reason: "Cannot check out the resolved Git commit.",
                source: sourceLocator,
              });
          }

          if (
            normalizedSource.subpath !== undefined &&
            (path.isAbsolute(normalizedSource.subpath) ||
              normalizedSource.subpath.includes("\\") ||
              normalizedSource.subpath.includes("\0") ||
              normalizedSource.subpath
                .split("/")
                .some((part) => part.length === 0 || part === "." || part === ".."))
          )
            return yield* SourceMaterializationFailedError.make({
              reason: "Expected a contained repository-relative source namespace.",
              source: sourceLocator,
            });

          const canonicalRepository = yield* fileSystem.realPath(repositoryPath);
          const commit = yield* childProcessSpawner
            .string(
              ChildProcess.make("git", ["rev-parse", "--verify", "HEAD^{commit}"], {
                cwd: canonicalRepository,
              }),
            )
            .pipe(
              Effect.map((output) => output.trim()),
              Effect.flatMap(Schema.decodeEffect(VerifiedCommitSchema)),
              Effect.mapError((error) =>
                SourceMaterializationFailedError.make({
                  source: sourceLocator,
                  reason: `Cannot verify resolved Git commit: ${String(error)}`,
                }),
              ),
            );
          const selectionPath =
            normalizedSource.subpath === undefined
              ? canonicalRepository
              : path.join(canonicalRepository, normalizedSource.subpath);
          const selectionExists = yield* fileSystem.exists(selectionPath);

          if (!selectionExists) {
            return yield* DiscoveryRootNotFoundError.make({
              path: selectionPath,
              source: sourceLocator,
            });
          }
          if ((yield* fileSystem.realPath(selectionPath)) !== selectionPath)
            return yield* SourceMaterializationFailedError.make({
              reason: "Selected Git namespace must not traverse symbolic links.",
              source: sourceLocator,
            });

          // The clone's administrative directory is acquisition machinery, not
          // an upstream toolbox resource (including when SKILL.md is at root).
          yield* fileSystem.remove(path.join(canonicalRepository, ".git"), { recursive: true });

          return {
            normalizedSource,
            commit,
            namespacePath: canonicalRepository,
            selectionPath,
            sourceLocator,
            workspacePath,
          } satisfies StagedSource;
        }

        const localSourcePath = normalizedSource.filepath;
        const sourceExists = yield* fileSystem.exists(localSourcePath);

        if (!sourceExists) {
          return yield* DiscoveryRootNotFoundError.make({
            path: localSourcePath,
            source: sourceLocator,
          });
        }

        return {
          normalizedSource,
          namespacePath: localSourcePath,
          selectionPath: localSourcePath,
          sourceLocator,
          workspacePath: localSourcePath,
        } satisfies StagedSource;
      });

      const stageNormalized = (source: NormalizedSource) =>
        materialize(source, source._tag === "LocalSource" ? source.filepath : source.URL);

      const stage = Effect.fnUntraced(function* (
        source: string,
      ): Effect.fn.Return<
        StagedSource,
        | PlatformError.PlatformError
        | MissingHomeDirectoryError
        | DiscoveryRootNotFoundError
        | InvalidSourceLocatorError
        | SourceMaterializationFailedError,
        import("effect/Scope").Scope
      > {
        const directories = yield* runtimeDirectories.getDirectories;
        const trimmedSource = source.trim();

        if (trimmedSource.length === 0) {
          return yield* InvalidSourceLocatorError.make({
            reason: "Source locator cannot be empty.",
            source,
          });
        }

        if (isUnsupportedUrlLocator(trimmedSource)) {
          return yield* InvalidSourceLocatorError.make({
            reason:
              "Unsupported source locator. Use a local path, file URL, github:, gitlab:, or a git repository URL.",
            source,
          });
        }

        const normalizedSource: NormalizedSource = isGitSourceLocator(trimmedSource)
          ? normalizeGitUrl(trimmedSource)
          : LocalSourceSchema.make({
              filepath: path.resolve(directories.currentWorkingDirectory, trimmedSource),
            });

        return yield* materialize(normalizedSource, source);
      });

      return SourceWorkspace.of({
        stage,
        stageNormalized,
      });
    }),
  );
}
