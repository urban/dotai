import { SecureRandom } from "effect/crypto";
import { Context, Effect, FileSystem, Layer, Path, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { PathEvidence } from "./PathEvidence.js";

type PlatformError = import("effect/PlatformError").PlatformError;
type PathIdentity = import("./PathEvidence.js").PathIdentity;
export class SafeWriteError extends Schema.TaggedError<
  SafeWriteError,
  { readonly brand: unique symbol }
>()("SafeWriteError", {
  destination: Schema.String,
  retained: Schema.String,
  reason: Schema.String,
}) {
  override get message(): string {
    return `${this.destination}: ${this.reason}. Inspect retained temporary material, if present: ${this.retained}. Preserve edits and reconcile only the affected paths before retrying.`;
  }
}

export class SafeWrites extends Context.Service<
  SafeWrites,
  {
    readonly replaceFile: (
      destination: string,
      content: string,
      beforePublish?: Effect.Effect<void, string>,
    ) => Effect.Effect<void, PlatformError | SafeWriteError>;
    readonly publishLink: (
      destination: string,
      target: string,
    ) => Effect.Effect<void, PlatformError | SafeWriteError>;
    readonly retain: (destination: string) => Effect.Effect<string, PlatformError | SafeWriteError>;
    readonly removeEmptyDirectory: (
      directory: string,
    ) => Effect.Effect<void, PlatformError | SafeWriteError>;
    readonly removeDirectory: (
      directory: string,
      expected: PathIdentity,
    ) => Effect.Effect<void, SafeWriteError>;
  }
>()("@urban/dotai-core/internal/filesystem/SafeWrites") {
  static readonly layer = Layer.effect(
    SafeWrites,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const secureRandom = yield* SecureRandom.SecureRandom;
      const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
      const evidence = yield* PathEvidence;
      const replaceFile = Effect.fnUntraced(function* (
        destination: string,
        content: string,
        beforePublish: Effect.Effect<void, string> = Effect.void,
      ) {
        const temporary = path.join(
          path.dirname(destination),
          `.dotai-write-${yield* secureRandom.uuidV4()}`,
        );
        yield* fs.writeFileString(temporary, content, { flag: "wx", mode: 0o600 }).pipe(
          Effect.andThen(beforePublish),
          Effect.andThen(fs.rename(temporary, destination)),
          Effect.mapError((error) =>
            SafeWriteError.make({ destination, retained: temporary, reason: String(error) }),
          ),
        );
      });
      const publishLink = Effect.fnUntraced(function* (destination: string, target: string) {
        const temporary = path.join(
          path.dirname(destination),
          `.dotai-link-${yield* secureRandom.uuidV4()}`,
        );
        yield* fs.symlink(target, temporary).pipe(
          Effect.andThen(fs.rename(temporary, destination)),
          Effect.mapError((error) =>
            SafeWriteError.make({ destination, retained: temporary, reason: String(error) }),
          ),
        );
      });
      const retain = Effect.fnUntraced(function* (destination: string) {
        const retained = path.join(
          path.dirname(destination),
          `.dotai-retained-${yield* secureRandom.uuidV4()}`,
        );
        yield* fs
          .rename(destination, retained)
          .pipe(
            Effect.mapError((error) =>
              SafeWriteError.make({ destination, retained, reason: String(error) }),
            ),
          );
        return retained;
      });
      const removeEmptyDirectory = Effect.fnUntraced(function* (directory: string) {
        const code = yield* processes.exitCode(
          ChildProcess.make("rmdir", ["--", directory], { stderr: "pipe" }),
        );
        if (code !== 0) {
          return yield* SafeWriteError.make({
            destination: directory,
            retained: directory,
            reason:
              "Cannot safely remove the empty owned directory; unexpected contents or replacement may require inspection",
          });
        }
      });
      const removeDirectory = (directory: string, expected: PathIdentity) =>
        Effect.gen(function* () {
          const actual = yield* evidence.inspect(directory);
          if (
            !expected.isDirectory() ||
            !actual.isDirectory() ||
            actual.dev !== expected.dev ||
            actual.ino !== expected.ino
          ) {
            return yield* SafeWriteError.make({
              destination: directory,
              retained: directory,
              reason: "Owned directory identity changed; cleanup refused",
            });
          }
          yield* fs.remove(directory, { recursive: true });
        }).pipe(
          Effect.mapError((error) =>
            error._tag === "SafeWriteError"
              ? error
              : SafeWriteError.make({
                  destination: directory,
                  retained: directory,
                  reason: String(error),
                }),
          ),
        );
      return SafeWrites.of({
        replaceFile,
        publishLink,
        retain,
        removeEmptyDirectory,
        removeDirectory,
      });
    }),
  );
}
