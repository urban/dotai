import { Context, Effect, Exit, FileSystem, Layer, Path, Result, Schema } from "effect";
import { withWriterLock } from "../filesystem/WriterLock.js";
import { RepoTrackingError } from "../../Repos.js";
import { makeSchemaJsonCodec } from "../persistence/SchemaJsonFile.js";

type PlatformError = import("effect/PlatformError").PlatformError;
type Operation = RepoTrackingError["operation"];

const RepoLinkRegistryStateSchema = Schema.Struct({
  version: Schema.Literal(1),
  links: Schema.Record(Schema.String, Schema.Array(Schema.String)),
}).annotate({ identifier: "RepoLinkRegistryState" });

type RepoLinkRegistryState = typeof RepoLinkRegistryStateSchema.Type;

const repoLinkRegistryJson = makeSchemaJsonCodec({ schema: RepoLinkRegistryStateSchema });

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

interface LinkChanges {
  readonly register: (link: string) => Effect.Effect<void, RepoTrackingError>;
  readonly unregister: (link: string) => Effect.Effect<void, RepoTrackingError>;
  readonly removeAll: Effect.Effect<void, RepoTrackingError>;
}

export type ReadRepoLinks = Effect.Effect<
  {
    readonly paths: ReadonlyArray<string>;
    readonly commit: <A, E>(
      change: (links: LinkChanges) => Effect.Effect<A, E>,
    ) => Effect.Effect<A, E | RepoTrackingError>;
  },
  PlatformError | RepoTrackingError
>;

export class RepoLinkRegistry extends Context.Service<
  RepoLinkRegistry,
  {
    readonly withWriter: <A, E>(
      operation: Operation,
      home: string,
      repoName: string,
      use: (read: ReadRepoLinks) => Effect.Effect<A, E>,
    ) => Effect.Effect<A, E | RepoTrackingError | PlatformError>;
  }
>()("@urban/dotai-core/internal/repos/RepoLinkRegistry") {
  static readonly layer = Layer.effect(
    RepoLinkRegistry,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      const read = (registry: string, operation: Operation) =>
        fs.readFileString(registry).pipe(
          Effect.flatMap((content) =>
            repoLinkRegistryJson.decode(content).pipe(
              Effect.mapError((error) =>
                RepoTrackingError.make({
                  operation,
                  reason: `${registry} is malformed: ${error.message}`,
                }),
              ),
            ),
          ),
          Effect.catchIf(
            (error) => error._tag === "PlatformError" && error.reason._tag === "NotFound",
            () => Effect.succeed(emptyRegistry()),
          ),
        );

      const save = (
        registry: string,
        operation: Operation,
        links: RepoLinkRegistryState["links"],
        verify: Effect.Effect<void, RepoTrackingError>,
      ) =>
        Effect.acquireUseRelease(
          fs.makeTempDirectory({
            directory: path.dirname(registry),
            prefix: ".repo-links-",
          }),
          // Keep the write result available if directory cleanup fails too.
          (directory) =>
            Effect.gen(function* () {
              const json = yield* repoLinkRegistryJson.encode({
                version: 1,
                links: sortedLinks(links),
              });
              const temporary = path.join(directory, "registry");
              const written = yield* Effect.result(
                fs.writeFileString(temporary, json, { flag: "wx", mode: 0o600 }),
              );
              // Exclusive creation can fail before ownership or after writing partial bytes.
              if (Result.isFailure(written) && written.failure.reason._tag === "AlreadyExists") {
                return yield* written.failure;
              }
              yield* Effect.fromResult(written).pipe(
                Effect.andThen(verify),
                Effect.andThen(fs.rename(temporary, registry)),
                Effect.onExitIf(Exit.isFailure, () => fs.remove(temporary, { force: true })),
              );
            }).pipe(Effect.result),
          (directory, exit) =>
            fs.remove(directory).pipe(
              Effect.mapError((error) => {
                const outcome = Exit.isFailure(exit)
                  ? `Save interrupted for ${registry}.`
                  : Result.isSuccess(exit.value)
                    ? `Saved ${registry}.`
                    : `Could not save ${registry}. ${exit.value.failure.message}`;
                return RepoTrackingError.make({
                  operation,
                  reason: `${outcome} Could not remove ${directory}. ${error.message} Inspect the retained directory and affected links before retrying.`,
                });
              }),
            ),
        ).pipe(
          Effect.flatMap(Effect.fromResult),
          Effect.mapError((error) =>
            error._tag === "RepoTrackingError"
              ? error
              : RepoTrackingError.make({
                  operation,
                  reason: `Could not update ${registry}. ${error.message} Project links may have changed. Inspect them before retrying.`,
                }),
          ),
          Effect.withSpan("RepoLinkRegistry.save"),
        );

      const snapshot = (
        registry: string,
        operation: Operation,
        repoName: string,
        verify: Effect.Effect<void, RepoTrackingError>,
      ): ReadRepoLinks =>
        Effect.gen(function* () {
          yield* verify;
          const state = yield* read(registry, operation);
          const paths = getOwnRegisteredPaths(state.links, repoName) ?? [];

          const replace = (next: ReadonlyArray<string>) => {
            const links =
              next.length === 0
                ? Object.fromEntries(
                    Object.entries(state.links).filter(([name]) => name !== repoName),
                  )
                : { ...state.links, [repoName]: next };
            return save(registry, operation, links, verify);
          };
          const changes: LinkChanges = {
            register: (link) => (paths.includes(link) ? Effect.void : replace([...paths, link])),
            unregister: (link) =>
              paths.includes(link) ? replace(paths.filter((entry) => entry !== link)) : Effect.void,
            removeAll: Object.hasOwn(state.links, repoName) ? replace([]) : Effect.void,
          };
          // A cancelled filesystem callback can still complete. Finish the
          // paired project and registry writes before admitting another writer.
          return {
            paths,
            commit: (change) =>
              verify.pipe(Effect.andThen(change(changes)), Effect.uninterruptible),
          };
        });

      return RepoLinkRegistry.of({
        withWriter: (operation, home, repoName, use) => {
          const root = path.join(home, ".dotai");
          const registry = path.join(root, "repo-links.json");
          const lockPath = registry + ".lock";
          return fs.makeDirectory(root, { recursive: true, mode: 0o700 }).pipe(
            Effect.andThen(
              withWriterLock({
                fs,
                lockPath,
                resource: "Repository",
                lockError: (reason) =>
                  RepoTrackingError.make({
                    operation,
                    reason: `${reason} at ${lockPath}. Stop repository writers and verify none is active before removing a stale lock. Inspect affected links before retrying.`,
                  }),
                use: (verify) => use(snapshot(registry, operation, repoName, verify)),
              }),
            ),
          );
        },
      });
    }),
  );
}
