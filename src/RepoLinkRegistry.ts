import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { Context, Effect, Layer, Schema } from "effect";

import { RuntimeDirectories } from "./RuntimeDirectories";

type MissingHomeDirectoryError = import("./RuntimeDirectories").MissingHomeDirectoryError;
type PlatformError = import("effect/PlatformError").PlatformError;

const RepoLinkRegistryStateSchema = Schema.Struct({
  version: Schema.Literal(1),
  links: Schema.Record(Schema.String, Schema.Array(Schema.String)),
}).annotate({ identifier: "RepoLinkRegistryState" });

type RepoLinkRegistryState = typeof RepoLinkRegistryStateSchema.Type;

const RepoLinkRegistryJsonSchema = Schema.fromJsonString(
  Schema.toCodecJson(RepoLinkRegistryStateSchema),
);

const decodeRegistryJson = Schema.decodeUnknownEffect(RepoLinkRegistryJsonSchema);
const encodeRegistryJson = Schema.encodeEffect(RepoLinkRegistryJsonSchema);

const emptyRegistry = (): RepoLinkRegistryState => ({
  version: 1,
  links: {},
});

const getOwnRegisteredPaths = (
  links: Readonly<Record<string, ReadonlyArray<string>>>,
  repoName: string,
) => (Object.hasOwn(links, repoName) ? links[repoName] : undefined);

const sortedLinks = (
  links: Readonly<Record<string, ReadonlyArray<string>>>,
): Record<string, ReadonlyArray<string>> =>
  Object.fromEntries(
    Object.entries(links)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([repoName, paths]) => [repoName, [...paths].sort()]),
  );

export class RepoLinkRegistryParseError extends Schema.TaggedErrorClass<RepoLinkRegistryParseError>()(
  "RepoLinkRegistryParseError",
  {
    path: Schema.String,
    reason: Schema.String,
  },
) {}

export class RepoLinkRegistryWriteError extends Schema.TaggedErrorClass<RepoLinkRegistryWriteError>()(
  "RepoLinkRegistryWriteError",
  {
    path: Schema.String,
    reason: Schema.String,
  },
) {}

export class RepoLinkRegistry extends Context.Service<
  RepoLinkRegistry,
  {
    readonly lookup: (
      repoName: string,
    ) => Effect.Effect<
      ReadonlyArray<string>,
      PlatformError | MissingHomeDirectoryError | RepoLinkRegistryParseError
    >;
    readonly register: (
      repoName: string,
      absoluteLinkPath: string,
    ) => Effect.Effect<
      void,
      | PlatformError
      | MissingHomeDirectoryError
      | RepoLinkRegistryParseError
      | RepoLinkRegistryWriteError
    >;
    readonly removeAll: (
      repoName: string,
    ) => Effect.Effect<
      void,
      | PlatformError
      | MissingHomeDirectoryError
      | RepoLinkRegistryParseError
      | RepoLinkRegistryWriteError
    >;
    readonly unregister: (
      repoName: string,
      absoluteLinkPath: string,
    ) => Effect.Effect<
      void,
      | PlatformError
      | MissingHomeDirectoryError
      | RepoLinkRegistryParseError
      | RepoLinkRegistryWriteError
    >;
    readonly validate: () => Effect.Effect<
      void,
      PlatformError | MissingHomeDirectoryError | RepoLinkRegistryParseError
    >;
  }
>()("dotai/RepoLinkRegistry") {
  static readonly layer = Layer.effect(
    RepoLinkRegistry,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const runtimeDirectories = yield* RuntimeDirectories;

      const getRegistryPath = Effect.fnUntraced(function* (): Effect.fn.Return<
        string,
        MissingHomeDirectoryError
      > {
        const directories = yield* runtimeDirectories.getDirectories();

        return path.join(directories.homeDirectory, ".dotai", "repo-links.json");
      });

      const read = Effect.fnUntraced(function* (): Effect.fn.Return<
        RepoLinkRegistryState,
        PlatformError | MissingHomeDirectoryError | RepoLinkRegistryParseError
      > {
        const registryPath = yield* getRegistryPath();
        const exists = yield* fileSystem.exists(registryPath);

        if (!exists) {
          return emptyRegistry();
        }

        const content = yield* fileSystem.readFileString(registryPath);

        return yield* decodeRegistryJson(content).pipe(
          Effect.mapError(
            (error) =>
              new RepoLinkRegistryParseError({
                path: registryPath,
                reason: error.message,
              }),
          ),
        );
      });

      const write = Effect.fnUntraced(function* (
        registry: RepoLinkRegistryState,
      ): Effect.fn.Return<
        void,
        PlatformError | MissingHomeDirectoryError | RepoLinkRegistryWriteError
      > {
        const registryPath = yield* getRegistryPath();
        const temporaryRegistryPath = `${registryPath}.tmp`;
        const json = yield* encodeRegistryJson({
          version: 1,
          links: sortedLinks(registry.links),
        }).pipe(
          Effect.map((encoded) => `${encoded}\n`),
          Effect.mapError(
            (error) =>
              new RepoLinkRegistryWriteError({
                path: registryPath,
                reason: error.message,
              }),
          ),
        );

        yield* fileSystem.makeDirectory(path.dirname(registryPath), { recursive: true });

        return yield* fileSystem.writeFileString(temporaryRegistryPath, json).pipe(
          Effect.andThen(fileSystem.rename(temporaryRegistryPath, registryPath)),
          Effect.catchTag("PlatformError", (error) =>
            fileSystem.remove(temporaryRegistryPath, { force: true }).pipe(
              Effect.catch(() => Effect.void),
              Effect.andThen(
                Effect.fail(
                  new RepoLinkRegistryWriteError({
                    path: registryPath,
                    reason: error.reason.message,
                  }),
                ),
              ),
            ),
          ),
        );
      });

      const register = Effect.fnUntraced(function* (
        repoName: string,
        absoluteLinkPath: string,
      ): Effect.fn.Return<
        void,
        | PlatformError
        | MissingHomeDirectoryError
        | RepoLinkRegistryParseError
        | RepoLinkRegistryWriteError
      > {
        const registry = yield* read();

        const registeredPaths = getOwnRegisteredPaths(registry.links, repoName) ?? [];

        if (registeredPaths.includes(absoluteLinkPath)) {
          return;
        }

        yield* write({
          version: 1,
          links: {
            ...registry.links,
            [repoName]: [...registeredPaths, absoluteLinkPath],
          },
        });
      });

      const unregister = Effect.fnUntraced(function* (
        repoName: string,
        absoluteLinkPath: string,
      ): Effect.fn.Return<
        void,
        | PlatformError
        | MissingHomeDirectoryError
        | RepoLinkRegistryParseError
        | RepoLinkRegistryWriteError
      > {
        const registry = yield* read();

        const registeredPaths = getOwnRegisteredPaths(registry.links, repoName);

        if (registeredPaths === undefined || !registeredPaths.includes(absoluteLinkPath)) {
          return;
        }

        const remainingPaths = registeredPaths.filter((linkPath) => linkPath !== absoluteLinkPath);
        const linksWithoutRepo = Object.fromEntries(
          Object.entries(registry.links).filter(([name]) => name !== repoName),
        );

        yield* write({
          version: 1,
          links:
            remainingPaths.length === 0
              ? linksWithoutRepo
              : {
                  ...linksWithoutRepo,
                  [repoName]: remainingPaths,
                },
        });
      });

      const removeAll = Effect.fnUntraced(function* (
        repoName: string,
      ): Effect.fn.Return<
        void,
        | PlatformError
        | MissingHomeDirectoryError
        | RepoLinkRegistryParseError
        | RepoLinkRegistryWriteError
      > {
        const registry = yield* read();

        if (getOwnRegisteredPaths(registry.links, repoName) === undefined) {
          return;
        }

        yield* write({
          version: 1,
          links: Object.fromEntries(
            Object.entries(registry.links).filter(([name]) => name !== repoName),
          ),
        });
      });

      return RepoLinkRegistry.of({
        lookup: (repoName) =>
          read().pipe(
            Effect.map((registry) => getOwnRegisteredPaths(registry.links, repoName) ?? []),
          ),
        register,
        removeAll,
        unregister,
        validate: () => read().pipe(Effect.asVoid),
      });
    }),
  );
}
