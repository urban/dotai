import { Context, Effect, FileSystem, Layer, Option, Path, Schema, Stream } from "effect";
import { CoreConfig } from "../../CoreConfig";
import * as ChildProcess from "effect/unstable/process/ChildProcess";
import * as ChildProcessSpawner from "effect/unstable/process/ChildProcessSpawner";

export class PathEvidenceError extends Schema.TaggedError<
  PathEvidenceError,
  { readonly brand: unique symbol }
>()("PathEvidenceError", { path: Schema.String, reason: Schema.String }) {
  override get message(): string {
    return `${this.path}: ${this.reason}`;
  }
}
type PlatformError = import("effect/PlatformError").PlatformError;
export interface PathIdentity {
  readonly dev: string;
  readonly ino: string;
  readonly mode: bigint;
  readonly size: bigint;
  readonly isDirectory: () => boolean;
  readonly isFile: () => boolean;
  readonly isSymbolicLink: () => boolean;
}

// rc112's Effect filesystem follows links in stat. The supported OS stat utility
// supplies unfollowed inode evidence through Effect's process adapter.
export class PathEvidence extends Context.Service<
  PathEvidence,
  {
    readonly inspect: (
      path: string,
    ) => Effect.Effect<PathIdentity, PlatformError | PathEvidenceError>;
    readonly optional: (
      path: string,
    ) => Effect.Effect<Option.Option<PathIdentity>, PlatformError | PathEvidenceError>;
    readonly linkText: (path: string) => Effect.Effect<string, PlatformError | PathEvidenceError>;
  }
>()("@urban/dotai-core/internal/filesystem/PathEvidence") {
  static readonly layer = Layer.effect(
    PathEvidence,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { platform } = yield* CoreConfig;
      const path = yield* Path.Path;
      const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
      const outputSchema = Schema.String.check(
        Schema.isPattern(/^[0-9]+:[0-9]+:[0-9a-f]+:[0-9]+\n?$/u),
      );
      const inspect = Effect.fnUntraced(function* (location: string) {
        if (platform !== "darwin" && platform !== "linux")
          return yield* PathEvidenceError.make({
            path: location,
            reason: "Managed skills require macOS or Linux local filesystem primitives.",
          });
        const arguments_ =
          platform === "darwin"
            ? ["-f", "%d:%i:%p:%z", "--", location]
            : ["-c", "%d:%i:%f:%s", "--", location];
        const output = yield* processes.string(
          ChildProcess.make("stat", arguments_, { stderr: "pipe" }),
        );
        yield* Schema.decodeEffect(outputSchema)(output).pipe(
          Effect.mapError(() =>
            PathEvidenceError.make({
              path: location,
              reason:
                "Cannot establish unfollowed filesystem identity with the platform stat utility.",
            }),
          ),
        );
        const parts = output.trim().split(":");
        const dev = parts[0];
        const ino = parts[1];
        const encodedMode = parts[2];
        const size = parts[3];
        if (
          dev === undefined ||
          ino === undefined ||
          encodedMode === undefined ||
          size === undefined
        )
          return yield* PathEvidenceError.make({
            path: location,
            reason: "Incomplete filesystem identity.",
          });
        const mode = BigInt(`${platform === "darwin" ? "0o" : "0x"}${encodedMode}`);
        const kind = mode & 0o170000n;
        return {
          dev,
          ino,
          mode,
          size: BigInt(size),
          isDirectory: () => kind === 0o040000n,
          isFile: () => kind === 0o100000n,
          isSymbolicLink: () => kind === 0o120000n,
        };
      });
      const optional = Effect.fnUntraced(function* (location: string) {
        const siblings = yield* fs.readDirectory(path.dirname(location)).pipe(
          Effect.catchIf(
            (error) => error.reason._tag === "NotFound",
            () => Effect.succeed<ReadonlyArray<string>>([]),
          ),
        );
        return siblings.includes(path.basename(location))
          ? Option.some(yield* inspect(location))
          : Option.none<PathIdentity>();
      });
      const linkText = (location: string) =>
        Effect.scoped(
          Effect.gen(function* () {
            const handle = yield* processes.spawn(
              ChildProcess.make("readlink", ["--", location], { stderr: "pipe" }),
            );
            const chunks = yield* Stream.runCollect(handle.stdout);
            if ((yield* handle.exitCode) !== 0)
              return yield* PathEvidenceError.make({
                path: location,
                reason: "Cannot read literal resource link bytes.",
              });
            const bytes = new Uint8Array(
              chunks.reduce((length, chunk) => length + chunk.byteLength, 0),
            );
            let offset = 0;
            for (const chunk of chunks) {
              bytes.set(chunk, offset);
              offset += chunk.byteLength;
            }
            return yield* Effect.try({
              try: () =>
                new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\n$/u, ""),
              catch: () =>
                PathEvidenceError.make({
                  path: location,
                  reason: "Resource link text is not valid UTF-8.",
                }),
            });
          }),
        );
      return PathEvidence.of({ inspect, optional, linkText });
    }),
  );
}
